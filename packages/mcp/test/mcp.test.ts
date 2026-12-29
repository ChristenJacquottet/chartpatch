import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import vm from "node:vm";
import {
  type ChartDataset,
  ChartpatchError,
  type ChartSpec,
  fromRows,
  suggestCharts,
  validateChart,
} from "@chartpatch/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CLI_VERSION, createDemoDatasets, runCli } from "../src/cli.js";
import { csvToDataset } from "../src/csv.js";
import {
  assertValidPrincipal,
  CHART_RESOURCE_URI_TEMPLATE,
  createChartpatchMcpServer,
  createHttpHandler,
  type HttpHandlerOptions,
  isValidPrincipal,
  JSONRPC_ERROR_CODES,
  type JsonRpcErrorResponse,
  type JsonRpcSuccessResponse,
  MCP_APP_CSP,
  MCP_APP_MIME_TYPE,
  MCP_APP_VIEW_URI,
  MCP_PROTOCOL_VERSION,
  type McpPrincipal,
  normalizePrincipal,
  renderChartAppHtml,
  serveStdio,
  toModelSafeError,
  toModelSafeIssues,
  toModelSafeSuggestion,
  toPrincipalKey,
} from "../src/index.js";

const PRINCIPAL_A: McpPrincipal = {
  tenantId: "tenant-alpha",
  subjectId: "alice",
  scope: "analytics:read",
};

const PRINCIPAL_B: McpPrincipal = {
  tenantId: "tenant-beta",
  subjectId: "bob",
  scope: "analytics:read",
};

const PRINCIPAL_A_OTHER_SCOPE: McpPrincipal = {
  tenantId: "tenant-alpha",
  subjectId: "alice",
  scope: "analytics:limited",
};

function makeRegionalDataset(overrides: Partial<ChartDataset> = {}): ChartDataset {
  return {
    schemaVersion: "1",
    id: "revenue-by-region",
    fields: [
      { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
      {
        id: "revenue",
        label: "Revenue",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
    ],
    rows: [
      { region: "East", revenue: 125000 },
      { region: "West", revenue: 98000 },
      { region: "Central", revenue: 112000 },
    ],
    grain: "aggregated",
    completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
    source: {
      provider: "fixture",
      resourceLabel: "Regional revenue (synthetic)",
      retrievedAt: "2026-10-31T12:00:00Z",
    },
    warnings: [],
    ...overrides,
  };
}

function makeCanaryDataset(): ChartDataset {
  return {
    schemaVersion: "1",
    id: "canary-sales",
    fields: [
      {
        id: "region",
        label: "CANARY_FIELD_LABEL_DIM_101",
        originalColumnId: "CANARY_ORIG_COL_DIM_102",
        type: "string",
        role: "dimension",
        nullable: false,
      },
      {
        id: "revenue",
        label: "CANARY_FIELD_LABEL_MEAS_103",
        originalColumnId: "CANARY_ORIG_COL_MEAS_104",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
      {
        id: "margin_pct",
        label: "CANARY_FIELD_LABEL_PCT_105",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "percent",
        percentScale: "fraction",
        aggregation: "avg",
      },
    ],
    rows: [
      { region: "CANARY_MCP_REGION_774", revenue: 9182736.45, margin_pct: 0.42 },
      { region: "CANARY_MCP_SECRET_NORTH_991", revenue: 4829103.25, margin_pct: 0.31 },
      { region: "Total", revenue: 14011839.7, margin_pct: 0.365 },
    ],
    grain: "aggregated",
    completeness: {
      status: "partial",
      returnedRows: 3,
      totalRows: 10,
      reason: "limit",
    },
    source: {
      provider: "custom",
      resourceLabel: "CANARY_SOURCE_RESOURCE_LABEL_201",
      modelLabel: "CANARY_SOURCE_MODEL_LABEL_202",
      retrievedAt: "2026-10-31T12:00:00Z",
    },
    warnings: [
      {
        code: "mixed-column-types",
        message: "CANARY_DATASET_WARNING_MSG_301 repeated CANARY_MCP_REGION_774",
        fieldId: "region",
      },
      {
        code: "private-east",
        message: "CANARY_DATASET_WARNING_MSG_301 private-east",
        fieldId: "UNDECLARED_VALUE",
      },
    ],
  };
}

function expectSuccess(res: unknown): JsonRpcSuccessResponse {
  expect(res).toBeTruthy();
  expect((res as JsonRpcErrorResponse).error).toBeUndefined();
  return res as JsonRpcSuccessResponse;
}

function expectError(res: unknown): JsonRpcErrorResponse {
  expect(res).toBeTruthy();
  expect((res as JsonRpcErrorResponse).error).toBeDefined();
  return res as JsonRpcErrorResponse;
}

describe("MCP handshake and protocol", () => {
  it("handles initialize, notifications/initialized, ping, tools/list, resources/list, and preloadable shell", async () => {
    const server = createChartpatchMcpServer({
      datasets: { "revenue-by-region": makeRegionalDataset() },
      defaultPrincipal: PRINCIPAL_A,
      name: "chartpatch-test",
      version: "0.1.0-preview.3",
    });

    const initRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    );
    const init = initRes.result as {
      protocolVersion: string;
      capabilities: { tools: object; resources: object };
      serverInfo: { name: string; version: string };
      instructions: string;
    };
    expect(init.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(init.capabilities).toEqual({ tools: {}, resources: {} });
    expect(init.serverInfo).toEqual({ name: "chartpatch-test", version: "0.1.0-preview.3" });
    expect(init.instructions).toContain("chart_propose");

    const notifRes = await server.handleMessage({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(notifRes).toBeNull();

    const pingRes = expectSuccess(
      await server.handleMessage({ jsonrpc: "2.0", id: 2, method: "ping" }),
    );
    expect(pingRes.result).toEqual({});

    const toolsRes = expectSuccess(
      await server.handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
    );
    const tools = (
      toolsRes.result as {
        tools: { name: string; inputSchema: object; _meta?: { ui?: { resourceUri: string } } }[];
      }
    ).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "chart_propose",
      "chart_suggest",
      "chart_edit",
      "chart_insights",
    ]);
    const proposeTool = tools.find((t) => t.name === "chart_propose")!;
    const editTool = tools.find((t) => t.name === "chart_edit")!;
    expect(proposeTool._meta?.ui?.resourceUri).toBe(MCP_APP_VIEW_URI);
    expect(editTool._meta?.ui?.resourceUri).toBe(MCP_APP_VIEW_URI);

    const resourcesRes = expectSuccess(
      await server.handleMessage({ jsonrpc: "2.0", id: 4, method: "resources/list" }),
    );
    const resources = (resourcesRes.result as { resources: { uri: string; mimeType: string }[] })
      .resources;
    expect(resources).toHaveLength(1);
    expect(resources[0]?.uri).toBe(MCP_APP_VIEW_URI);
    expect(resources[0]?.mimeType).toBe(MCP_APP_MIME_TYPE);

    const templatesRes = expectSuccess(
      await server.handleMessage({ jsonrpc: "2.0", id: 5, method: "resources/templates/list" }),
    );
    const templates = (
      templatesRes.result as { resourceTemplates: { uriTemplate: string; mimeType: string }[] }
    ).resourceTemplates;
    expect(templates[0]?.uriTemplate).toBe(CHART_RESOURCE_URI_TEMPLATE);
    expect(templates[0]?.mimeType).toBe(MCP_APP_MIME_TYPE);

    const unknownMethod = expectError(
      await server.handleMessage({ jsonrpc: "2.0", id: 6, method: "unknown/method" }),
    );
    expect(unknownMethod.error.code).toBe(JSONRPC_ERROR_CODES.METHOD_NOT_FOUND);
  });

  it("serves preloadable MCP Apps shell with host handshake on ui://chartpatch/app and template literal", async () => {
    const server = createChartpatchMcpServer({
      datasets: { "revenue-by-region": makeRegionalDataset() },
      defaultPrincipal: PRINCIPAL_A,
    });

    for (const uri of [MCP_APP_VIEW_URI, CHART_RESOURCE_URI_TEMPLATE]) {
      const readRes = expectSuccess(
        await server.handleMessage({
          jsonrpc: "2.0",
          id: `shell-${uri}`,
          method: "resources/read",
          params: { uri },
        }),
      );
      const content = (
        readRes.result as { contents: [{ uri: string; mimeType: string; text: string }] }
      ).contents[0];
      expect(content.uri).toBe(uri);
      expect(content.mimeType).toBe(MCP_APP_MIME_TYPE);
      expect(content.text).toContain(
        `<meta http-equiv="Content-Security-Policy" content="${MCP_APP_CSP}">`,
      );
      expect(content.text).toContain("ui/initialize");
      expect(content.text).toContain("ui/notifications/initialized");
      expect(content.text).toContain("ui/notifications/tool-result");
      expect(content.text).toContain("ui/notifications/host-context-changed");
      expect(content.text).not.toContain("innerHTML");
      expect(content.text).not.toContain("eval(");
      expect(content.text).not.toMatch(/<[^>]*\son[a-z]+\s*=/i);
      expect(content.text.match(/<script\b/gi)).toHaveLength(1);
    }

    // Execute the static MCP Apps script against a minimal host window harness to verify the
    // live ui/initialize -> ui/notifications/initialized + theme sync + tool-result handshake.
    const shellContent = await server.readResource(MCP_APP_VIEW_URI, PRINCIPAL_A);
    expect(shellContent).not.toBeNull();
    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(shellContent!.text);
    expect(scriptMatch).not.toBeNull();

    const posted: unknown[] = [];
    const listeners: ((ev: { source: unknown; data: unknown }) => void)[] = [];
    const attrs = new Map<string, string>();
    const makeMockEl = () => {
      const el = {
        textContent: "",
        className: "",
        colSpan: 1,
        children: [] as unknown[],
        get firstChild() {
          return this.children[0] ?? null;
        },
        appendChild(child: unknown) {
          this.children.push(child);
          return child;
        },
        removeChild(child: unknown) {
          const i = this.children.indexOf(child);
          if (i >= 0) this.children.splice(i, 1);
          return child;
        },
        setAttribute(_k: string, _v: string) {},
        getAttribute(_k: string) {
          return null;
        },
        addEventListener(_e: string, _fn: () => void) {},
      };
      return el;
    };
    const titleEl = makeMockEl();
    const statusEl = makeMockEl();
    const metaEl = makeMockEl();
    const fieldsEl = makeMockEl();
    const svgHost = makeMockEl();
    const shellEl = {
      querySelector(sel: string) {
        if (sel === "[data-cp-status]") return statusEl;
        if (sel === "[data-cp-meta]") return metaEl;
        if (sel === "[data-cp-fields]") return fieldsEl;
        if (sel === "[data-cp-badge-svg]") return svgHost;
        return null;
      },
    };
    const parentWin = {
      postMessage(msg: unknown) {
        posted.push(msg);
      },
    };
    const mockWindow = {
      parent: parentWin,
      addEventListener(type: string, fn: (ev: { source: unknown; data: unknown }) => void) {
        if (type === "message") listeners.push(fn);
      },
    };
    const mockDocument = {
      documentElement: {
        setAttribute(k: string, v: string) {
          attrs.set(k, v);
        },
      },
      getElementById(id: string) {
        return id === "cp-title" ? titleEl : null;
      },
      querySelector(sel: string) {
        return sel === "[data-cp-shell]" ? shellEl : null;
      },
      querySelectorAll() {
        return [];
      },
      createElement() {
        return makeMockEl();
      },
      createElementNS() {
        return makeMockEl();
      },
    };

    vm.runInNewContext(scriptMatch![1]!, { window: mockWindow, document: mockDocument });

    // 1. App sends ui/initialize immediately on load.
    expect(posted).toHaveLength(1);
    const initMsg = posted[0] as { jsonrpc: string; id: string; method: string };
    expect(initMsg.jsonrpc).toBe("2.0");
    expect(initMsg.method).toBe("ui/initialize");

    // 2. Host replies to ui/initialize with dark theme -> app replies ui/notifications/initialized.
    for (const listener of listeners) {
      listener({
        source: parentWin,
        data: {
          jsonrpc: "2.0",
          id: initMsg.id,
          result: { protocolVersion: "2026-01-26", hostContext: { theme: "dark" } },
        },
      });
    }
    expect(attrs.get("data-theme")).toBe("dark");
    expect(posted).toHaveLength(2);
    expect((posted[1] as { method: string }).method).toBe("ui/notifications/initialized");

    // 3. Host sends theme change + tool-result notifications.
    for (const listener of listeners) {
      listener({
        source: parentWin,
        data: {
          jsonrpc: "2.0",
          method: "ui/notifications/host-context-changed",
          params: { theme: "light" },
        },
      });
      listener({
        source: parentWin,
        data: {
          jsonrpc: "2.0",
          method: "ui/notifications/tool-result",
          params: {
            structuredContent: {
              status: "complete",
              spec: { type: "bar" },
              dataset: {
                id: "sales",
                rowCount: 3,
                fields: [{ id: "region", type: "string", role: "dimension" }],
              },
              uiResourceUri: "ui://chartpatch/chart/r1",
              modelDescriptors: ["has-leader"],
            },
          },
        },
      });
    }
    expect(attrs.get("data-theme")).toBe("light");
    expect(titleEl.textContent).toBe("Chartpatch bar view");
    expect(statusEl.textContent).toContain("Status: complete");
    expect(metaEl.children.length).toBe(2);
    expect(fieldsEl.children.length).toBe(1);
    expect(svgHost.children.length).toBe(1);
    // App immediately requests the authorized chart view via JSON-RPC resources/read.
    expect(posted).toHaveLength(3);
    expect(posted[2]).toMatchObject({
      jsonrpc: "2.0",
      method: "resources/read",
      params: { uri: "ui://chartpatch/chart/r1" },
    });
  });

  it("executes complete MCP Apps lifecycle: ui/initialize -> tool-result -> host resources/read -> mounted SVG marks, exact table, toggle, and revocation clearing", async () => {
    let allowAccess = true;
    const server = createChartpatchMcpServer({
      createResultId: () => "live-app-1",
      resolveDataset: (id, ctx) => {
        if (id === "revenue-by-region" && ctx.principal.subjectId === "alice" && allowAccess) {
          return makeRegionalDataset();
        }
        return undefined;
      },
    });

    // Lightweight real HTML/SVG DOM + DOMParser for executing MCP_APP_SCRIPT end-to-end in node:vm.
    const decodeEntities = (raw: string) =>
      raw
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&quot;", '"')
        .replaceAll("&#39;", "'")
        .replaceAll("&amp;", "&");

    class MiniNode {
      nodeType: number;
      tagName: string;
      nodeName: string;
      nodeValue: string | null;
      attrsMap = new Map<string, string>();
      childNodes: MiniNode[] = [];
      hidden = false;
      colSpan = 1;
      listeners = new Map<string, (() => void)[]>();

      constructor(nodeType: number, tagOrText: string) {
        this.nodeType = nodeType;
        if (nodeType === 3) {
          this.tagName = "";
          this.nodeName = "#text";
          this.nodeValue = tagOrText;
        } else {
          this.tagName = tagOrText;
          this.nodeName = tagOrText;
          this.nodeValue = null;
        }
      }

      get className(): string {
        return this.attrsMap.get("class") ?? "";
      }
      set className(v: string) {
        this.attrsMap.set("class", v);
      }

      get attributes(): { name: string; value: string }[] {
        return [...this.attrsMap.entries()].map(([name, value]) => ({ name, value }));
      }

      get children(): MiniNode[] {
        return this.childNodes.filter((n) => n.nodeType === 1);
      }

      get firstChild(): MiniNode | null {
        return this.childNodes[0] ?? null;
      }

      get textContent(): string {
        if (this.nodeType === 3) return this.nodeValue ?? "";
        return this.childNodes.map((c) => c.textContent).join("");
      }
      set textContent(v: string) {
        this.childNodes = v ? [new MiniNode(3, String(v))] : [];
      }

      setAttribute(name: string, value: string): void {
        this.attrsMap.set(name, String(value));
        if (name === "hidden") this.hidden = true;
      }
      getAttribute(name: string): string | null {
        return this.attrsMap.get(name) ?? null;
      }
      removeAttribute(name: string): void {
        this.attrsMap.delete(name);
        if (name === "hidden") this.hidden = false;
      }

      appendChild(child: MiniNode): MiniNode {
        this.childNodes.push(child);
        return child;
      }
      removeChild(child: MiniNode): MiniNode {
        const idx = this.childNodes.indexOf(child);
        if (idx >= 0) this.childNodes.splice(idx, 1);
        return child;
      }

      addEventListener(type: string, fn: () => void): void {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }

      click(): void {
        for (const fn of this.listeners.get("click") ?? []) {
          fn.call(this);
        }
      }

      matches(selector: string): boolean {
        if (this.nodeType !== 1) return false;
        const tag = this.tagName.toLowerCase();
        if (selector.startsWith("#")) return this.attrsMap.get("id") === selector.slice(1);
        const attrEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(selector);
        if (attrEq) return this.attrsMap.get(attrEq[1]!) === attrEq[2]!;
        const attrHas = /^\[([^=\]]+)\]$/.exec(selector);
        if (attrHas) return this.attrsMap.has(attrHas[1]!);
        const tagClass = /^([a-z0-9]+)\.([a-z0-9_-]+)$/i.exec(selector);
        if (tagClass) {
          const classes = (this.attrsMap.get("class") ?? "").split(/\s+/);
          return tag === tagClass[1]!.toLowerCase() && classes.includes(tagClass[2]!);
        }
        return tag === selector.toLowerCase();
      }

      querySelectorAll(selector: string): MiniNode[] {
        const out: MiniNode[] = [];
        const walk = (n: MiniNode) => {
          for (const c of n.childNodes) {
            if (c.nodeType === 1) {
              if (c.matches(selector)) out.push(c);
              walk(c);
            }
          }
        };
        walk(this);
        return out;
      }

      querySelector(selector: string): MiniNode | null {
        return this.querySelectorAll(selector)[0] ?? null;
      }
    }

    const VOID_TAGS = new Set(["meta", "br", "hr", "img", "input", "link"]);
    function parseHtmlToDoc(html: string) {
      const root = new MiniNode(1, "#document");
      const stack: MiniNode[] = [root];
      const tokenRe =
        /<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!DOCTYPE[^>]*>|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+))?)*)\s*(\/?)>|([^<]+)/gi;
      let match: RegExpExecArray | null = tokenRe.exec(html);
      while (match !== null) {
        const full = match[0];
        if (full.toLowerCase().startsWith("<script")) {
          // Record script node so sanitizer-stripping tests prove <script> is dropped!
          const sNode = new MiniNode(1, "script");
          sNode.appendChild(new MiniNode(3, full));
          stack[stack.length - 1]!.appendChild(sNode);
        } else if (full.toLowerCase().startsWith("<style") || full.startsWith("<!")) {
          // Skip style/doctype.
        } else if (match[1]) {
          const closing = match[1].toLowerCase();
          for (let i = stack.length - 1; i > 0; i--) {
            if (stack[i]!.tagName.toLowerCase() === closing) {
              stack.length = i;
              break;
            }
          }
        } else if (match[2]) {
          const tag = match[2];
          const rawAttrs = match[3] ?? "";
          const selfClosing = match[4] === "/" || VOID_TAGS.has(tag.toLowerCase());
          const el = new MiniNode(1, tag);
          const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+)))?/g;
          let am = attrRe.exec(rawAttrs);
          while (am !== null) {
            const aName = am[1]!;
            const aVal = am[2] ?? am[3] ?? am[4] ?? "";
            el.setAttribute(aName, decodeEntities(aVal));
            am = attrRe.exec(rawAttrs);
          }
          stack[stack.length - 1]!.appendChild(el);
          if (!selfClosing) stack.push(el);
        } else if (match[5]) {
          stack[stack.length - 1]!.appendChild(new MiniNode(3, decodeEntities(match[5])));
        }
        match = tokenRe.exec(html);
      }
      return {
        documentElement: root.querySelector("html") ?? new MiniNode(1, "html"),
        querySelector: (sel: string) => root.querySelector(sel),
        querySelectorAll: (sel: string) => root.querySelectorAll(sel),
        getElementById: (id: string) => root.querySelector(`#${id}`),
        createElement: (tag: string) => new MiniNode(1, tag),
        createElementNS: (_ns: string, tag: string) => new MiniNode(1, tag),
        createTextNode: (text: string) => new MiniNode(3, text),
      };
    }

    // 1. Preload ui://chartpatch/app from the real server.
    const appShell = expectSuccess(
      await server.handleMessage(
        {
          jsonrpc: "2.0",
          id: "preload",
          method: "resources/read",
          params: { uri: MCP_APP_VIEW_URI },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    const shellHtml = (appShell.result as { contents: [{ text: string }] }).contents[0].text;
    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(shellHtml);
    expect(scriptMatch).not.toBeNull();

    const appDoc = parseHtmlToDoc(shellHtml);
    const posted: unknown[] = [];
    const listeners: ((ev: { source: unknown; data: unknown }) => void)[] = [];
    const parentWin = {
      postMessage(msg: unknown) {
        posted.push(msg);
      },
    };
    const mockWindow = {
      parent: parentWin,
      addEventListener(type: string, fn: (ev: { source: unknown; data: unknown }) => void) {
        if (type === "message") listeners.push(fn);
      },
    };
    class MockDOMParser {
      parseFromString(text: string) {
        return parseHtmlToDoc(text);
      }
    }

    const deliverFromHost = (data: unknown) => {
      for (const fn of listeners) fn({ source: parentWin, data });
    };

    vm.runInNewContext(scriptMatch![1]!, {
      window: mockWindow,
      document: appDoc,
      DOMParser: MockDOMParser,
    });

    // 2. Complete ui/initialize -> ui/notifications/initialized handshake.
    const initMsg = posted[0] as { id: string; method: string };
    expect(initMsg.method).toBe("ui/initialize");
    deliverFromHost({
      jsonrpc: "2.0",
      id: initMsg.id,
      result: { protocolVersion: "2026-01-26", hostContext: { theme: "dark" } },
    });
    expect(appDoc.documentElement.getAttribute("data-theme")).toBe("dark");
    expect((posted[1] as { method: string }).method).toBe("ui/notifications/initialized");

    // 3. Call real chart_propose on server and forward tool-result to the preloaded MCP App.
    const proposeRes = expectSuccess(
      await server.handleMessage(
        {
          jsonrpc: "2.0",
          id: "p-live",
          method: "tools/call",
          params: { name: "chart_propose", arguments: { datasetId: "revenue-by-region" } },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    deliverFromHost({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: proposeRes.result,
    });

    // 4. App emits JSON-RPC resources/read for ui://chartpatch/chart/live-app-1.
    const readReq = posted[2] as {
      jsonrpc: string;
      id: string;
      method: string;
      params: { uri: string };
    };
    expect(readReq.jsonrpc).toBe("2.0");
    expect(readReq.method).toBe("resources/read");
    expect(readReq.params.uri).toBe("ui://chartpatch/chart/live-app-1");

    // 5. Host executes resources/read against REAL server.handleMessage and delivers authorized HTML!
    const serverReadRes = await server.handleMessage(readReq, { principal: PRINCIPAL_A });
    deliverFromHost(serverReadRes);

    const mounted = appDoc.querySelector("[data-cp-mounted]")!;
    const shell = appDoc.querySelector("[data-cp-shell]")!;
    expect(mounted.hidden).toBe(false);
    expect(shell.hidden).toBe(true);

    // Mounted DOM contains real SVG chart marks AND real exact-value table cells!
    const svg = mounted.querySelector("svg.cp-svg");
    expect(svg).not.toBeNull();
    const rects = svg!.querySelectorAll("rect");
    expect(rects.length).toBeGreaterThanOrEqual(3);

    const table = mounted.querySelector("table.cp-table");
    expect(table).not.toBeNull();
    expect(table!.textContent).toContain("East");
    expect(table!.textContent).toContain("$125,000");
    expect(table!.textContent).toContain("West");
    expect(table!.textContent).toContain("$98,000");
    expect(table!.textContent).toContain("Central");
    expect(table!.textContent).toContain("$112,000");
    // No scripts mounted!
    expect(mounted.querySelectorAll("script")).toHaveLength(0);

    // 6. Chart / Table view toggle works in the mounted DOM!
    const chartBtn = mounted.querySelector('[data-view-btn="chart"]')!;
    const tableBtn = mounted.querySelector('[data-view-btn="table"]')!;
    const chartPanel = mounted.querySelector('[data-view-panel="chart"]')!;
    const tablePanel = mounted.querySelector('[data-view-panel="table"]')!;
    expect(chartPanel.hidden).toBe(false);
    expect(tablePanel.hidden).toBe(true);

    tableBtn.click();
    expect(chartPanel.hidden).toBe(true);
    expect(tablePanel.hidden).toBe(false);
    expect(tableBtn.getAttribute("aria-pressed")).toBe("true");
    expect(chartBtn.getAttribute("aria-pressed")).toBe("false");

    chartBtn.click();
    expect(chartPanel.hidden).toBe(false);
    expect(tablePanel.hidden).toBe(true);

    // 7. Unauthorized / revoked resources/read error clears prior chart/table and never leaves stale data!
    allowAccess = false;
    deliverFromHost({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: proposeRes.result,
    });
    const revokedReadReq = posted[3] as {
      jsonrpc: string;
      id: string;
      method: string;
      params: { uri: string };
    };
    const revokedReadRes = await server.handleMessage(revokedReadReq, { principal: PRINCIPAL_A });
    deliverFromHost(revokedReadRes);

    expect(mounted.hidden).toBe(true);
    expect(mounted.childNodes).toHaveLength(0);
    expect(mounted.textContent).not.toContain("$125,000");
    expect(shell.hidden).toBe(false);
    expect(shell.querySelector("[data-cp-status]")!.textContent).toBe(
      "Unable to load authorized chart view.",
    );

    // 8. Sanitizer strips injected <script>, <img>, and inline on* handlers from hostile HTML responses.
    deliverFromHost({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: proposeRes.result,
    });
    const xssReadReq = posted[4] as { id: string; params: { uri: string } };
    deliverFromHost({
      jsonrpc: "2.0",
      id: xssReadReq.id,
      result: {
        contents: [
          {
            uri: xssReadReq.params.uri,
            mimeType: MCP_APP_MIME_TYPE,
            text: `<!DOCTYPE html><html><body><figure class="cp-card"><script>alert(1)</script><img src="x" onerror="alert(1)"><svg class="cp-svg" onload="alert(1)" viewBox="0 0 100 100"><rect x="0" y="0" width="20" height="20" onclick="alert(1)"/></svg></figure></body></html>`,
          },
        ],
      },
    });
    expect(mounted.hidden).toBe(false);
    expect(mounted.querySelectorAll("script")).toHaveLength(0);
    expect(mounted.querySelectorAll("img")).toHaveLength(0);
    const safeSvg = mounted.querySelector("svg.cp-svg")!;
    expect(safeSvg.getAttribute("onload")).toBeNull();
    expect(safeSvg.getAttribute("viewBox")).toBe("0 0 100 100");
    const safeRect = safeSvg.querySelector("rect")!;
    expect(safeRect.getAttribute("onclick")).toBeNull();
  });
});

describe("MCP tools: chart_propose, chart_suggest, chart_edit, chart_insights", () => {
  it("keeps the eight-slice donut warning and bar chart advice in suggestions", () => {
    const dataset = makeRegionalDataset({
      rows: Array.from({ length: 8 }, (_, i) => ({ region: `Region ${i}`, revenue: i + 1 })),
      completeness: { status: "complete", returnedRows: 8, totalRows: 8 },
    });
    const donut = suggestCharts(dataset).find((s) => s.spec.type === "donut")!;
    const summary = toModelSafeSuggestion(donut, dataset);
    expect(summary.warningCodes).toContain("lint/donut-many-slices");
    expect(summary.warnings).toContainEqual(expect.stringMatching(/bar chart/i));
  });

  it("keeps the single-point line warning, without cell values or labels", () => {
    const dataset = makeRegionalDataset({
      fields: [
        { id: "day", label: "Private day label", type: "date", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Private revenue label",
          type: "number",
          role: "measure",
          nullable: false,
        },
      ],
      rows: [{ day: "2026-01-01", revenue: 7310041 }],
      completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
    });
    const checked = validateChart(dataset, {
      schemaVersion: "1",
      id: "trend",
      datasetId: dataset.id,
      title: "Trend",
      type: "line",
      x: "day",
      measures: ["revenue"],
    });
    const issues = toModelSafeIssues(checked.warnings, "warning", new Set(["day", "revenue"]));
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: "lint/line-single-point",
        message: expect.stringMatching(/KPI card or a bar chart/),
      }),
    );
    expect(JSON.stringify(issues)).not.toMatch(/Private|7310041|2026-01-01/);
  });

  it("proposes, edits with reauthorization, undoes, and serves insights and ui:// resources", async () => {
    const dataset = makeRegionalDataset();
    const resolveDataset = vi.fn(async (id: string, ctx: { principal: McpPrincipal }) =>
      id === dataset.id && ctx.principal.tenantId === PRINCIPAL_A.tenantId ? dataset : undefined,
    );
    let seq = 0;
    const server = createChartpatchMcpServer({
      resolveDataset,
      defaultPrincipal: PRINCIPAL_A,
      createResultId: () => `res-${++seq}`,
      computeInsights: (d, s) => ({
        schemaVersion: "1",
        datasetId: d.id,
        specId: s.id,
        uiInsights: [
          {
            id: "leader",
            kind: "leader",
            severity: "positive",
            label: "Leader",
            value: "$125,000",
            detail: "East leads Revenue at $125,000.",
          },
        ],
        modelDescriptors: ["has-leader", "has-complete-share"],
      }),
    });

    // 1. chart_suggest
    const suggestRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "s1",
        method: "tools/call",
        params: {
          name: "chart_suggest",
          arguments: { datasetId: "revenue-by-region", maxSuggestions: 3 },
        },
      }),
    );
    const suggestResult = suggestRes.result as {
      content: [{ type: "text"; text: string }];
      isError?: boolean;
    };
    expect(suggestResult.isError).toBeUndefined();
    const suggestBody = JSON.parse(suggestResult.content[0].text);
    expect(suggestBody.dataset.id).toBe("revenue-by-region");
    expect(suggestBody.dataset.rowCount).toBe(3);
    expect(suggestBody.dataset.fields[0].label).toBeUndefined();
    expect(suggestBody.suggestions.length).toBeGreaterThan(0);
    expect(suggestBody.suggestions[0].spec.type).toBe("bar");
    expect(suggestBody.suggestions[0].spec.title).toBeUndefined();
    expect(resolveDataset).toHaveBeenCalledTimes(1);

    // 2. chart_propose (auto)
    const proposeRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "p1",
        method: "tools/call",
        params: {
          name: "chart_propose",
          arguments: { datasetId: "revenue-by-region" },
        },
      }),
    );
    const proposeCall = proposeRes.result as {
      content: [{ type: "text"; text: string }];
      _meta?: { ui?: { resourceUri: string } };
      isError?: boolean;
    };
    expect(proposeCall.isError).toBeUndefined();
    expect(proposeCall._meta?.ui?.resourceUri).toBe("ui://chartpatch/chart/res-1");
    const proposeBody = JSON.parse(proposeCall.content[0].text);
    expect(proposeBody.status).toBe("complete");
    expect(proposeBody.resultId).toBe("res-1");
    expect(proposeBody.uiResourceUri).toBe("ui://chartpatch/chart/res-1");
    expect(proposeBody.modelDescriptors).toEqual(["has-leader", "has-complete-share"]);
    expect(proposeBody.uiInsights).toBeUndefined();
    expect(proposeBody.spec.title).toBeUndefined();
    expect(resolveDataset).toHaveBeenCalledTimes(2);

    // 3. resources/list exposes ui://chartpatch/app AND ui://chartpatch/chart/res-1
    const listRes = expectSuccess(
      await server.handleMessage({ jsonrpc: "2.0", id: "r1", method: "resources/list" }),
    );
    const resources = (listRes.result as { resources: { uri: string; mimeType: string }[] })
      .resources;
    expect(resources.map((r) => r.uri)).toEqual([MCP_APP_VIEW_URI, "ui://chartpatch/chart/res-1"]);
    expect(resources[1]?.mimeType).toBe(MCP_APP_MIME_TYPE);

    // 4. chart_edit applies in-place after reauthorizing dataset access
    const editRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "e1",
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: {
            resultId: "res-1",
            edit: { op: "setTitle", value: "Q4 Regional Revenue" },
          },
        },
      }),
    );
    const editCall = editRes.result as {
      content: [{ type: "text"; text: string }];
      isError?: boolean;
    };
    expect(editCall.isError).toBeUndefined();
    const editBody = JSON.parse(editCall.content[0].text);
    // Title is stripped from model-facing tool output, while kept in the UI view.
    expect(editBody.spec.title).toBeUndefined();
    expect(editBody.uiResourceUri).toBe("ui://chartpatch/chart/res-1");

    // 5. Invalid chart_edit returns repairable CHART_INVALID and keeps previous spec intact
    const badEditRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "e2",
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: {
            resultId: "res-1",
            edit: { op: "setVariant", value: "dashed" }, // bar does not support dashed
          },
        },
      }),
    );
    const badEditCall = badEditRes.result as {
      content: [{ type: "text"; text: string }];
      isError?: boolean;
    };
    expect(badEditCall.isError).toBe(true);
    const badEditBody = JSON.parse(badEditCall.content[0].text);
    expect(badEditBody.error.code).toBe("CHART_INVALID");
    expect(badEditBody.error.issues[0]?.code).toBe("unsupported-variant");

    // Previous title is still intact in the authorized UI resource
    const readAfterBad = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r2",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/res-1" },
      }),
    );
    const htmlAfterBad = (
      readAfterBad.result as { contents: [{ uri: string; mimeType: string; text: string }] }
    ).contents[0].text;
    expect(htmlAfterBad).toContain("Q4 Regional Revenue");
    expect(htmlAfterBad).toContain("$125,000");

    // Undo restores the original title
    const undone = await server.undoResult("res-1");
    expect(undone?.title).toBe("Revenue by Region");

    // 6. chart_insights by resultId
    const insById = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "i1",
        method: "tools/call",
        params: { name: "chart_insights", arguments: { resultId: "res-1" } },
      }),
    );
    const insBody = JSON.parse((insById.result as { content: [{ text: string }] }).content[0].text);
    expect(insBody).toEqual({
      schemaVersion: "1",
      datasetId: "revenue-by-region",
      specId: undone?.id,
      modelDescriptors: ["has-leader", "has-complete-share"],
      uiResourceUri: "ui://chartpatch/chart/res-1",
    });

    // 7. chart_insights by { datasetId, spec }
    const insBySpec = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "i2",
        method: "tools/call",
        params: {
          name: "chart_insights",
          arguments: { datasetId: "revenue-by-region", spec: undone },
        },
      }),
    );
    const insSpecBody = JSON.parse(
      (insBySpec.result as { content: [{ text: string }] }).content[0].text,
    );
    expect(insSpecBody).toEqual({
      schemaVersion: "1",
      datasetId: "revenue-by-region",
      specId: undone?.id,
      modelDescriptors: ["has-leader", "has-complete-share"],
    });
  });

  it("handles CHART_INVALID recovery, unknown datasets/results, and resolver errors safely", async () => {
    const dataset = makeRegionalDataset();
    const server = createChartpatchMcpServer({
      defaultPrincipal: PRINCIPAL_A,
      resolveDataset: (id) => {
        if (id === "revenue-by-region") return dataset;
        if (id === "forbidden") throw new ChartpatchError("ACCESS_DENIED");
        if (id === "crash") throw new Error("secret upstream password=hunter2");
        return undefined;
      },
    });

    // Invalid spec in chart_propose returns repairable CHART_INVALID without throwing
    const badSpecRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "chart_propose",
          arguments: {
            datasetId: "revenue-by-region",
            spec: {
              schemaVersion: "1",
              id: "bad-bar",
              datasetId: "revenue-by-region",
              title: "Broken chart",
              type: "bar",
              category: "nonexistent",
              measures: ["revenue"],
              orientation: "vertical",
              stacking: "none",
            },
          },
        },
      }),
    );
    const badSpecCall = badSpecRes.result as { content: [{ text: string }]; isError?: boolean };
    expect(badSpecCall.isError).toBe(true);
    const badSpecBody = JSON.parse(badSpecCall.content[0].text);
    expect(badSpecBody.status).toBe("error");
    expect(badSpecBody.error.code).toBe("CHART_INVALID");
    expect(badSpecBody.error.issues[0]?.code).toBe("unknown-field");

    // Unknown dataset -> RESOURCE_NOT_FOUND
    const missingRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "does-not-exist" } },
      }),
    );
    const missingBody = JSON.parse(
      (missingRes.result as { content: [{ text: string }] }).content[0].text,
    );
    expect(missingBody.error.code).toBe("RESOURCE_NOT_FOUND");

    // ACCESS_DENIED from ChartpatchError
    const deniedRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "forbidden" } },
      }),
    );
    const deniedBody = JSON.parse(
      (deniedRes.result as { content: [{ text: string }] }).content[0].text,
    );
    expect(deniedBody.error.code).toBe("ACCESS_DENIED");

    // Generic error -> INTERNAL_ERROR with ZERO leak of raw exception text
    const crashRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "crash" } },
      }),
    );
    expect(JSON.stringify(crashRes)).not.toContain("hunter2");
    const crashBody = JSON.parse(
      (crashRes.result as { content: [{ text: string }] }).content[0].text,
    );
    expect(crashBody.error.code).toBe("INTERNAL_ERROR");

    // Unknown resultId on chart_edit & chart_insights
    const badEdit = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: { resultId: "missing-id", edit: { op: "setTitle", value: "New" } },
        },
      }),
    );
    expect(
      JSON.parse((badEdit.result as { content: [{ text: string }] }).content[0].text).error.code,
    ).toBe("RESOURCE_NOT_FOUND");

    const badIns = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "chart_insights", arguments: { resultId: "missing-id" } },
      }),
    );
    expect(
      JSON.parse((badIns.result as { content: [{ text: string }] }).content[0].text).error.code,
    ).toBe("RESOURCE_NOT_FOUND");
  });
});

describe("Principal-scoped isolation and reauthorization", () => {
  it("isolates Principal A and Principal B over handleMessage and revokes stale results immediately", async () => {
    const datasetA = makeRegionalDataset({
      id: "secret-a",
      rows: [
        { region: "SECRET_TENANT_A_ROW", revenue: 777000 },
        { region: "West", revenue: 222000 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    });
    let allowA = true;
    const server = createChartpatchMcpServer({
      createResultId: () => "res-shared-id",
      resolveDataset: (datasetId, ctx) => {
        if (
          datasetId === "secret-a" &&
          ctx.principal.tenantId === PRINCIPAL_A.tenantId &&
          ctx.principal.subjectId === PRINCIPAL_A.subjectId &&
          ctx.principal.scope === PRINCIPAL_A.scope
        ) {
          if (!allowA) throw new ChartpatchError("ACCESS_DENIED");
          return datasetA;
        }
        return undefined;
      },
    });

    // Unauthenticated call without defaultPrincipal is rejected cleanly.
    const unauth = expectError(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "u0",
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "secret-a" } },
      }),
    );
    expect(unauth.error.code).toBe(JSONRPC_ERROR_CODES.UNAUTHORIZED);

    // Invalid blank principal is rejected.
    const invalidPrin = expectError(
      await server.handleMessage(
        { jsonrpc: "2.0", id: "u1", method: "resources/list" },
        { principal: { tenantId: "   ", subjectId: "alice", scope: "read" } },
      ),
    );
    expect(invalidPrin.error.code).toBe(JSONRPC_ERROR_CODES.UNAUTHORIZED);

    // Principal A creates a chart result.
    const proposeA = expectSuccess(
      await server.handleMessage(
        {
          jsonrpc: "2.0",
          id: "a1",
          method: "tools/call",
          params: { name: "chart_propose", arguments: { datasetId: "secret-a" } },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    expect(
      (proposeA.result as { _meta?: { ui?: { resourceUri: string } } })._meta?.ui?.resourceUri,
    ).toBe("ui://chartpatch/chart/res-shared-id");

    // Principal B (different tenant) AND Principal A with different scope CANNOT see A's result.
    for (const otherPrincipal of [PRINCIPAL_B, PRINCIPAL_A_OTHER_SCOPE]) {
      const listOther = expectSuccess(
        await server.handleMessage(
          { jsonrpc: "2.0", id: "b-list", method: "resources/list" },
          { principal: otherPrincipal },
        ),
      );
      const uris = (listOther.result as { resources: { uri: string }[] }).resources.map(
        (r) => r.uri,
      );
      expect(uris).toEqual([MCP_APP_VIEW_URI]);

      const readOther = expectError(
        await server.handleMessage(
          {
            jsonrpc: "2.0",
            id: "b-read",
            method: "resources/read",
            params: { uri: "ui://chartpatch/chart/res-shared-id" },
          },
          { principal: otherPrincipal },
        ),
      );
      expect(readOther.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);
      expect(JSON.stringify(readOther)).not.toContain("SECRET_TENANT_A_ROW");

      const editOther = expectSuccess(
        await server.handleMessage(
          {
            jsonrpc: "2.0",
            id: "b-edit",
            method: "tools/call",
            params: {
              name: "chart_edit",
              arguments: {
                resultId: "res-shared-id",
                edit: { op: "setTitle", value: "Hijacked Title" },
              },
            },
          },
          { principal: otherPrincipal },
        ),
      );
      const editOtherBody = JSON.parse(
        (editOther.result as { content: [{ text: string }] }).content[0].text,
      );
      expect(editOtherBody.error.code).toBe("RESOURCE_NOT_FOUND");

      const insightsOther = expectSuccess(
        await server.handleMessage(
          {
            jsonrpc: "2.0",
            id: "b-ins",
            method: "tools/call",
            params: { name: "chart_insights", arguments: { resultId: "res-shared-id" } },
          },
          { principal: otherPrincipal },
        ),
      );
      const insightsOtherBody = JSON.parse(
        (insightsOther.result as { content: [{ text: string }] }).content[0].text,
      );
      expect(insightsOtherBody.error.code).toBe("RESOURCE_NOT_FOUND");

      expect(await server.undoResult("res-shared-id", otherPrincipal)).toBeNull();
    }

    // Principal A CAN read before revocation, and title wasn't hijacked.
    const readA = expectSuccess(
      await server.handleMessage(
        {
          jsonrpc: "2.0",
          id: "a-read",
          method: "resources/read",
          params: { uri: "ui://chartpatch/chart/res-shared-id" },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    const htmlA = (readA.result as { contents: [{ text: string }] }).contents[0].text;
    expect(htmlA).toContain("SECRET_TENANT_A_ROW");
    expect(htmlA).not.toContain("Hijacked Title");

    // Now REVOKE Principal A's dataset access!
    allowA = false;

    // 1) resources/read immediately denies AND evicts the stale result.
    const readRevoked = expectError(
      await server.handleMessage(
        {
          jsonrpc: "2.0",
          id: "a-read-revoked",
          method: "resources/read",
          params: { uri: "ui://chartpatch/chart/res-shared-id" },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    expect(readRevoked.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);

    // Re-grant & recreate twice to verify revocation on chart_edit and chart_insights too.
    allowA = true;
    let idSeq = 0;
    const server2 = createChartpatchMcpServer({
      createResultId: () => `rev-${++idSeq}`,
      resolveDataset: (datasetId, ctx) => {
        if (datasetId === "secret-a" && ctx.principal.subjectId === "alice") {
          if (!allowA) throw new ChartpatchError("ACCESS_DENIED");
          return datasetA;
        }
        return undefined;
      },
    });
    for (let i = 0; i < 3; i++) {
      await server2.handleMessage(
        {
          jsonrpc: "2.0",
          id: `p-${i}`,
          method: "tools/call",
          params: { name: "chart_propose", arguments: { datasetId: "secret-a" } },
        },
        { principal: PRINCIPAL_A },
      );
    }

    allowA = false;

    // chart_edit denies with ACCESS_DENIED and evicts rev-1.
    const editRevoked = expectSuccess(
      await server2.handleMessage(
        {
          jsonrpc: "2.0",
          id: "e-rev",
          method: "tools/call",
          params: {
            name: "chart_edit",
            arguments: { resultId: "rev-1", edit: { op: "setTitle", value: "Still Allowed?" } },
          },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    expect(
      JSON.parse((editRevoked.result as { content: [{ text: string }] }).content[0].text).error
        .code,
    ).toBe("ACCESS_DENIED");

    // chart_insights denies with ACCESS_DENIED and evicts rev-2.
    const insRevoked = expectSuccess(
      await server2.handleMessage(
        {
          jsonrpc: "2.0",
          id: "i-rev",
          method: "tools/call",
          params: { name: "chart_insights", arguments: { resultId: "rev-2" } },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    expect(
      JSON.parse((insRevoked.result as { content: [{ text: string }] }).content[0].text).error.code,
    ).toBe("ACCESS_DENIED");

    // resources/list omits and evicts rev-3 (returns only preloadable shell).
    const listRevoked = expectSuccess(
      await server2.handleMessage(
        { jsonrpc: "2.0", id: "l-rev", method: "resources/list" },
        { principal: PRINCIPAL_A },
      ),
    );
    expect(
      (listRevoked.result as { resources: { uri: string }[] }).resources.map((r) => r.uri),
    ).toEqual([MCP_APP_VIEW_URI]);

    // Even if access is later re-granted, evicted entries stay evicted.
    allowA = true;
    const readAfterEviction = expectError(
      await server2.handleMessage(
        {
          jsonrpc: "2.0",
          id: "r-post-evict",
          method: "resources/read",
          params: { uri: "ui://chartpatch/chart/rev-1" },
        },
        { principal: PRINCIPAL_A },
      ),
    );
    expect(readAfterEviction.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);
  });

  it("enforces 2-principal isolation over shared createHttpHandler", async () => {
    const datasetA = makeRegionalDataset({
      id: "shared-http-ds",
      rows: [{ region: "HTTP_SECRET_A_ONLY", revenue: 555000 }],
      completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
    });
    let allowAlice = true;
    const server = createChartpatchMcpServer({
      createResultId: () => "http-isolated-1",
      resolveDataset: (datasetId, ctx) => {
        if (datasetId === "shared-http-ds" && ctx.principal.subjectId === "alice" && allowAlice) {
          return datasetA;
        }
        return undefined;
      },
    });
    const handler = createHttpHandler(server, {
      resolvePrincipal(request) {
        const token = request.headers.get("authorization");
        if (token === "Bearer token-alice") return PRINCIPAL_A;
        if (token === "Bearer token-bob") return PRINCIPAL_B;
        return null;
      },
    });

    const postAs = (token: string, body: unknown) =>
      handler(
        new Request("https://chartpatch.dev/mcp", {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        }),
      );

    // Alice creates result.
    const proposeRes = await postAs("token-alice", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "chart_propose", arguments: { datasetId: "shared-http-ds" } },
    });
    expect(proposeRes.status).toBe(200);

    // Bob lists resources -> only shell, NOT Alice's chart.
    const bobListRes = await postAs("token-bob", {
      jsonrpc: "2.0",
      id: 2,
      method: "resources/list",
    });
    const bobListJson = (await bobListRes.json()) as JsonRpcSuccessResponse;
    expect(
      (bobListJson.result as { resources: { uri: string }[] }).resources.map((r) => r.uri),
    ).toEqual([MCP_APP_VIEW_URI]);

    // Bob tries to read Alice's HTML table -> -32002, zero leak!
    const bobReadRes = await postAs("token-bob", {
      jsonrpc: "2.0",
      id: 3,
      method: "resources/read",
      params: { uri: "ui://chartpatch/chart/http-isolated-1" },
    });
    const bobReadText = await bobReadRes.text();
    expect(bobReadText).not.toContain("HTTP_SECRET_A_ONLY");
    expect((JSON.parse(bobReadText) as JsonRpcErrorResponse).error.code).toBe(
      JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND,
    );

    // Bob tries to edit Alice's chart -> RESOURCE_NOT_FOUND.
    const bobEditRes = await postAs("token-bob", {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "chart_edit",
        arguments: { resultId: "http-isolated-1", edit: { op: "setTitle", value: "Bob" } },
      },
    });
    const bobEditJson = (await bobEditRes.json()) as JsonRpcSuccessResponse;
    expect(
      JSON.parse((bobEditJson.result as { content: [{ text: string }] }).content[0].text).error
        .code,
    ).toBe("RESOURCE_NOT_FOUND");

    // Revoking Alice's dataset access immediately blocks Alice's subsequent HTTP read.
    allowAlice = false;
    const aliceReadRevoked = await postAs("token-alice", {
      jsonrpc: "2.0",
      id: 5,
      method: "resources/read",
      params: { uri: "ui://chartpatch/chart/http-isolated-1" },
    });
    expect(((await aliceReadRevoked.json()) as JsonRpcErrorResponse).error.code).toBe(
      JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND,
    );
  });

  it("re-renders fresh row-level authorized rows (3 -> 2) across read, edit, insights, and undo, and evicts entries invalidated by narrowing", async () => {
    let currentDataset: ChartDataset = makeRegionalDataset({
      id: "rls-sales",
      rows: [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
        { region: "REMOVED_ROW_CANARY_999", revenue: 888000 },
      ],
      completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
    });
    let seq = 0;
    const server = createChartpatchMcpServer({
      defaultPrincipal: PRINCIPAL_A,
      createResultId: () => `rls-${++seq}`,
      resolveDataset: (datasetId, ctx) => {
        if (datasetId === "rls-sales" && ctx.principal.tenantId === PRINCIPAL_A.tenantId) {
          return currentDataset;
        }
        return undefined;
      },
    });

    // 1. Propose bar chart with 3 rows and edit title once so undo stack is populated.
    const proposeBar = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "p1",
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "rls-sales" } },
      }),
    );
    expect(
      JSON.parse((proposeBar.result as { content: [{ text: string }] }).content[0].text).dataset
        .rowCount,
    ).toBe(3);

    await server.handleMessage({
      jsonrpc: "2.0",
      id: "e0",
      method: "tools/call",
      params: {
        name: "chart_edit",
        arguments: { resultId: "rls-1", edit: { op: "setTitle", value: "Before Narrowing" } },
      },
    });

    // Also propose a donut chart (valid while dataset is complete with 3 positive rows).
    const proposeDonut = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "p2",
        method: "tools/call",
        params: {
          name: "chart_propose",
          arguments: {
            datasetId: "rls-sales",
            spec: {
              schemaVersion: "1",
              id: "rls-donut",
              datasetId: "rls-sales",
              title: "Regional share",
              type: "donut",
              category: "region",
              value: "revenue",
            },
          },
        },
      }),
    );
    expect(
      JSON.parse((proposeDonut.result as { content: [{ text: string }] }).content[0].text).status,
    ).toBe("complete");

    // 2. Row-level authorization narrows the dataset from 3 rows -> 2 rows (omitting canary row)!
    currentDataset = makeRegionalDataset({
      id: "rls-sales",
      rows: [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    });

    // resources/read MUST render solely from the fresh 2-row dataset — ZERO stale 3rd row!
    const readNarrowed = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r1",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/rls-1" },
      }),
    );
    const narrowedHtml = (readNarrowed.result as { contents: [{ text: string }] }).contents[0].text;
    expect(narrowedHtml).not.toContain("REMOVED_ROW_CANARY_999");
    expect(narrowedHtml).not.toContain("888,000");
    expect(narrowedHtml).toContain("East");
    expect(narrowedHtml).toContain("West");
    expect(narrowedHtml).toContain("2 rows");

    // chart_edit MUST operate on the fresh 2-row dataset!
    const editNarrowed = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "e1",
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: { resultId: "rls-1", edit: { op: "setTitle", value: "After Narrowing" } },
        },
      }),
    );
    const editBody = JSON.parse(
      (editNarrowed.result as { content: [{ text: string }] }).content[0].text,
    );
    expect(editBody.dataset.rowCount).toBe(2);

    // chart_insights MUST compute descriptors from the fresh 2-row dataset!
    const insNarrowed = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "i1",
        method: "tools/call",
        params: { name: "chart_insights", arguments: { resultId: "rls-1" } },
      }),
    );
    expect(
      JSON.parse((insNarrowed.result as { content: [{ text: string }] }).content[0].text).datasetId,
    ).toBe("rls-sales");

    // undoResult MUST re-resolve fresh 2-row data, and subsequent resources/read STILL omits row 3!
    const undone = await server.undoResult("rls-1", PRINCIPAL_A);
    expect(undone?.title).toBe("Before Narrowing");
    const readAfterUndo = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r2",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/rls-1" },
      }),
    );
    const undoHtml = (readAfterUndo.result as { contents: [{ text: string }] }).contents[0].text;
    expect(undoHtml).not.toContain("REMOVED_ROW_CANARY_999");
    expect(undoHtml).toContain("Before Narrowing");
    expect(undoHtml).toContain("2 rows");

    // 3. Narrowing makes the stored donut invalid (partial completeness -> donut-incomplete)!
    currentDataset = makeRegionalDataset({
      id: "rls-sales",
      rows: [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
      ],
      completeness: { status: "partial", returnedRows: 2, totalRows: 3, reason: "limit" },
    });

    // resources/read MUST evict the invalidated donut and return -32002 (NEVER stale HTML)!
    const readInvalidDonut = expectError(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r3",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/rls-2" },
      }),
    );
    expect(readInvalidDonut.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);
    expect(JSON.stringify(readInvalidDonut)).not.toContain("REMOVED_ROW_CANARY_999");

    // Even if completeness is restored later, the evicted entry stays evicted!
    currentDataset = makeRegionalDataset({
      id: "rls-sales",
      rows: [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    });
    const readAfterRestore = expectError(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r4",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/rls-2" },
      }),
    );
    expect(readAfterRestore.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);

    // Also test KPI invalidated when rows change from 1 -> 2: resources/list evicts it automatically!
    currentDataset = makeRegionalDataset({
      id: "rls-sales",
      rows: [{ region: "East", revenue: 125000 }],
      completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
    });
    await server.handleMessage({
      jsonrpc: "2.0",
      id: "p3",
      method: "tools/call",
      params: {
        name: "chart_propose",
        arguments: {
          datasetId: "rls-sales",
          spec: {
            schemaVersion: "1",
            id: "rls-kpi",
            datasetId: "rls-sales",
            title: "Total revenue",
            type: "kpi",
            value: "revenue",
          },
        },
      },
    });
    currentDataset = makeRegionalDataset({
      id: "rls-sales",
      rows: [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    });
    const listAfterKpiInvalid = expectSuccess(
      await server.handleMessage({ jsonrpc: "2.0", id: "l1", method: "resources/list" }),
    );
    const listedUris = (
      listAfterKpiInvalid.result as { resources: { uri: string }[] }
    ).resources.map((r) => r.uri);
    expect(listedUris).not.toContain("ui://chartpatch/chart/rls-3");
    expect(listedUris).toContain("ui://chartpatch/chart/rls-1");
  });

  it("reauthorizes using the EXACT original requested dataset alias key (never substituting dataset.id)", async () => {
    const internalDataset = makeRegionalDataset({ id: "internal-orders" });
    const observedKeys: { key: string; op: string; reauthorize?: boolean }[] = [];
    const resolveDataset = vi.fn(
      (datasetKey: string, ctx: { operation: string; reauthorize?: boolean }) => {
        observedKeys.push({
          key: datasetKey,
          op: ctx.operation,
          ...(ctx.reauthorize !== undefined ? { reauthorize: ctx.reauthorize } : {}),
        });
        // ONLY the external alias key is authorized; calling with "internal-orders" returns undefined!
        if (datasetKey === "alias-orders") return internalDataset;
        return undefined;
      },
    );

    const server = createChartpatchMcpServer({
      defaultPrincipal: PRINCIPAL_A,
      createResultId: () => "alias-res-1",
      resolveDataset,
    });

    // 1. Propose via alias key "alias-orders" (dataset.id is "internal-orders").
    const propose = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "alias-orders" } },
      }),
    );
    const proposeBody = JSON.parse(
      (propose.result as { content: [{ text: string }] }).content[0].text,
    );
    expect(proposeBody.status).toBe("complete");
    expect(proposeBody.dataset.id).toBe("internal-orders");

    // 2. resources/list reauthorizes via "alias-orders".
    const listRes = expectSuccess(
      await server.handleMessage({ jsonrpc: "2.0", id: 2, method: "resources/list" }),
    );
    expect(
      (listRes.result as { resources: { uri: string }[] }).resources.map((r) => r.uri),
    ).toContain("ui://chartpatch/chart/alias-res-1");

    // 3. resources/read reauthorizes via "alias-orders".
    const readRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 3,
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/alias-res-1" },
      }),
    );
    expect((readRes.result as { contents: [{ text: string }] }).contents[0].text).toContain(
      "$125,000",
    );

    // 4. chart_edit reauthorizes via "alias-orders".
    const editRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: { resultId: "alias-res-1", edit: { op: "setTitle", value: "Updated Alias" } },
        },
      }),
    );
    expect(
      JSON.parse((editRes.result as { content: [{ text: string }] }).content[0].text).status,
    ).toBe("complete");

    // 5. chart_insights reauthorizes via "alias-orders".
    const insRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "chart_insights", arguments: { resultId: "alias-res-1" } },
      }),
    );
    expect(
      JSON.parse((insRes.result as { content: [{ text: string }] }).content[0].text).datasetId,
    ).toBe("internal-orders");

    // 6. undoResult reauthorizes via "alias-orders".
    const undone = await server.undoResult("alias-res-1", PRINCIPAL_A);
    expect(undone).not.toBeNull();

    // Verify EVERY SINGLE call passed "alias-orders" and NEVER "internal-orders"!
    expect(observedKeys.map((o) => o.op)).toEqual([
      "chart_propose",
      "resources/list",
      "resources/read",
      "chart_edit",
      "chart_insights",
      "undo",
    ]);
    expect(observedKeys.every((o) => o.key === "alias-orders")).toBe(true);
    expect(observedKeys.some((o) => o.key === "internal-orders")).toBe(false);
    expect(observedKeys.slice(1).every((o) => o.reauthorize === true)).toBe(true);
  });

  it("enforces byte-exact principal identity without whitespace collapse and unambiguous JSON tuple keys", async () => {
    // 1. Unit checks: whitespace-padded, empty, and control-char principals are rejected cleanly.
    const invalidPrincipals: McpPrincipal[] = [
      { tenantId: "T ", subjectId: "alice", scope: "read" },
      { tenantId: " T", subjectId: "alice", scope: "read" },
      { tenantId: "T", subjectId: "alice ", scope: "read" },
      { tenantId: "T", subjectId: "alice", scope: " read" },
      { tenantId: "T\u00A0", subjectId: "alice", scope: "read" },
      { tenantId: "", subjectId: "alice", scope: "read" },
      { tenantId: "   ", subjectId: "alice", scope: "read" },
      { tenantId: "T\x00x", subjectId: "alice", scope: "read" },
      { tenantId: "T\nx", subjectId: "alice", scope: "read" },
      { tenantId: "T\x1fx", subjectId: "alice", scope: "read" },
      { tenantId: "T\x7fx", subjectId: "alice", scope: "read" },
    ];
    for (const bad of invalidPrincipals) {
      expect(normalizePrincipal(bad)).toBeNull();
      expect(isValidPrincipal(bad)).toBe(false);
      expect(() => assertValidPrincipal(bad)).toThrow(TypeError);
    }

    // 2. Colon-containing tuples ("a:b", "c") vs ("a", "b:c") produce strictly distinct JSON tuple keys.
    const pColon1: McpPrincipal = { tenantId: "a:b", subjectId: "c", scope: "read" };
    const pColon2: McpPrincipal = { tenantId: "a", subjectId: "b:c", scope: "read" };
    expect(toPrincipalKey(pColon1)).toBe('["a:b","c","read"]');
    expect(toPrincipalKey(pColon2)).toBe('["a","b:c","read"]');
    expect(toPrincipalKey(pColon1)).not.toBe(toPrincipalKey(pColon2));

    // 3. HTTP + direct server isolation: "T" vs "T " and ("a:b","c") vs ("a","b:c").
    const secretT = makeRegionalDataset({
      id: "tenant-t-secret",
      rows: [{ region: "SECRET_TENANT_T_ONLY", revenue: 999000 }],
      completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
    });
    const secretAB = makeRegionalDataset({
      id: "ab-secret",
      rows: [{ region: "SECRET_AB_ONLY", revenue: 444000 }],
      completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
    });
    let seq = 0;
    const server = createChartpatchMcpServer({
      createResultId: () => `prin-${++seq}`,
      resolveDataset: (id, ctx) => {
        if (id === "tenant-t-secret" && ctx.principal.tenantId === "T") return secretT;
        if (
          id === "ab-secret" &&
          ctx.principal.tenantId === "a:b" &&
          ctx.principal.subjectId === "c"
        ) {
          return secretAB;
        }
        return undefined;
      },
    });
    const handler = createHttpHandler(server, {
      resolvePrincipal(req) {
        const auth = req.headers.get("authorization");
        if (auth === "Bearer T") return { tenantId: "T", subjectId: "u", scope: "s" };
        if (auth === "Bearer T-space") return { tenantId: "T ", subjectId: "u", scope: "s" };
        if (auth === "Bearer ab-c") return pColon1;
        if (auth === "Bearer a-bc") return pColon2;
        return null;
      },
    });

    const postAs = (token: string, body: unknown) =>
      handler(
        new Request("https://chartpatch.dev/mcp", {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        }),
      );

    // Tenant "T" creates prin-1.
    const tPropose = await postAs("T", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "chart_propose", arguments: { datasetId: "tenant-t-secret" } },
    });
    expect(tPropose.status).toBe(200);

    // Tenant "T " MUST be rejected with 401 and can NEVER list, read, or edit "T"'s results!
    for (const reqBody of [
      { jsonrpc: "2.0", id: 2, method: "resources/list" },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/prin-1" },
      },
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: { resultId: "prin-1", edit: { op: "setTitle", value: "Hijack" } },
        },
      },
    ]) {
      const res = await postAs("T-space", reqBody);
      expect(res.status).toBe(401);
      const bodyText = await res.text();
      expect(bodyText).not.toContain("SECRET_TENANT_T_ONLY");
    }

    // Direct handleMessage with "T " also rejects cleanly with -32001 UNAUTHORIZED.
    const directSpace = expectError(
      await server.handleMessage(
        {
          jsonrpc: "2.0",
          id: "d1",
          method: "resources/read",
          params: { uri: "ui://chartpatch/chart/prin-1" },
        },
        { principal: { tenantId: "T ", subjectId: "u", scope: "s" } },
      ),
    );
    expect(directSpace.error.code).toBe(JSONRPC_ERROR_CODES.UNAUTHORIZED);
    expect(await server.listResources({ tenantId: "T ", subjectId: "u", scope: "s" })).toEqual([]);
    expect(
      await server.readResource("ui://chartpatch/chart/prin-1", {
        tenantId: "T ",
        subjectId: "u",
        scope: "s",
      }),
    ).toBeNull();

    // ("a:b", "c") creates prin-2; ("a", "b:c") CANNOT list or read prin-2!
    const abPropose = await postAs("ab-c", {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "chart_propose", arguments: { datasetId: "ab-secret" } },
    });
    expect(abPropose.status).toBe(200);

    const abcListRes = await postAs("a-bc", { jsonrpc: "2.0", id: 6, method: "resources/list" });
    expect(abcListRes.status).toBe(200);
    const abcListJson = (await abcListRes.json()) as JsonRpcSuccessResponse;
    expect(
      (abcListJson.result as { resources: { uri: string }[] }).resources.map((r) => r.uri),
    ).toEqual([MCP_APP_VIEW_URI]);

    const abcReadRes = await postAs("a-bc", {
      jsonrpc: "2.0",
      id: 7,
      method: "resources/read",
      params: { uri: "ui://chartpatch/chart/prin-2" },
    });
    const abcReadText = await abcReadRes.text();
    expect(abcReadText).not.toContain("SECRET_AB_ONLY");
    expect((JSON.parse(abcReadText) as JsonRpcErrorResponse).error.code).toBe(
      JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND,
    );
  });
});

describe("Planted-canary strict model-safe output boundary", () => {
  it("strips ALL row, warning, field.label, resourceLabel, and spec display-text canaries from every tool output while preserving them escaped in UI HTML", async () => {
    const canaryDataset = makeCanaryDataset();
    const canaryValidSpec: ChartSpec = {
      schemaVersion: "1",
      id: "canary-bar",
      datasetId: "canary-sales",
      title: "CANARY_SPEC_TITLE_401",
      description: "CANARY_SPEC_DESC_402",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
      presentation: {
        palette: "default",
        series: {
          revenue: { label: "CANARY_SERIES_LABEL_403" },
        },
      },
    };
    const canaryComboSpec: ChartSpec = {
      schemaVersion: "1",
      id: "canary-combo",
      datasetId: "canary-sales",
      title: "CANARY_COMBO_TITLE_404",
      description: "CANARY_COMBO_DESC_405",
      type: "combo",
      category: "region",
      barMeasures: ["revenue"],
      lineMeasures: ["margin_pct"],
      dualAxis: true,
      barAxisLabel: "CANARY_BAR_AXIS_406",
      lineAxisLabel: "CANARY_LINE_AXIS_407",
    };

    let idSeq = 0;
    const server = createChartpatchMcpServer({
      datasets: { [canaryDataset.id]: canaryDataset },
      defaultPrincipal: PRINCIPAL_A,
      createResultId: () => `canary-res-${++idSeq}`,
      computeInsights: (d, s) => ({
        schemaVersion: "1",
        datasetId: d.id,
        specId: s.id,
        uiInsights: [
          {
            id: "leader",
            kind: "leader",
            severity: "positive",
            label: "CANARY_INSIGHT_LABEL_501",
            value: "$9,182,736.45",
            detail:
              "CANARY_MCP_REGION_774 leads at $9,182,736.45 (vs CANARY_MCP_SECRET_NORTH_991 at 4829103.25).",
          },
        ],
        modelDescriptors: ["has-leader", "partial-completeness"],
      }),
    });

    const responses: unknown[] = [];

    // 1. chart_suggest (triggers partial + possible-total-row lints + label-bearing suggestion reasons)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "chart_suggest", arguments: { datasetId: "canary-sales" } },
      }),
    );

    // 2. chart_propose (auto -> needs-mapping with suggestions)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "canary-sales" } },
      }),
    );

    // 3. chart_propose (explicit valid bar spec with title, description, presentation.series canaries)
    const barProposeRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "chart_propose",
          arguments: { datasetId: "canary-sales", spec: canaryValidSpec },
        },
      }),
    );
    responses.push(barProposeRes);
    const barResultId = JSON.parse(
      (barProposeRes.result as { content: [{ text: string }] }).content[0].text,
    ).resultId as string;

    // 4. chart_propose (explicit valid dual-axis combo spec with barAxisLabel/lineAxisLabel canaries)
    const comboProposeRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "chart_propose",
          arguments: { datasetId: "canary-sales", spec: canaryComboSpec },
        },
      }),
    );
    responses.push(comboProposeRes);
    const comboResultId = JSON.parse(
      (comboProposeRes.result as { content: [{ text: string }] }).content[0].text,
    ).resultId as string;

    // 5. chart_propose (invalid donut on non-additive field -> CHART_INVALID with core raw message containing field.label!)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "chart_propose",
          arguments: {
            datasetId: "canary-sales",
            spec: {
              schemaVersion: "1",
              id: "bad-donut",
              datasetId: "canary-sales",
              title: "CANARY_INVALID_SPEC_TITLE_408",
              description: "CANARY_INVALID_SPEC_DESC_409",
              type: "donut",
              category: "region",
              value: "margin_pct",
              presentation: {
                series: {
                  CANARY_SERIES_KEY_410: { label: "CANARY_SERIES_LABEL_411" },
                },
              },
            },
          },
        },
      }),
    );

    // 6. chart_edit (valid setTitle with canary -> stripped from model response, kept in UI)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: {
            resultId: barResultId,
            edit: { op: "setTitle", value: "CANARY_EDITED_TITLE_412" },
          },
        },
      }),
    );

    // 7. chart_edit (invalid edit -> CHART_INVALID)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: {
            resultId: barResultId,
            edit: { op: "setVariant", value: "dashed" },
          },
        },
      }),
    );

    // 8. chart_insights (by resultId)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "chart_insights", arguments: { resultId: barResultId } },
      }),
    );

    // 9. chart_insights (by { datasetId, spec } valid)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: {
          name: "chart_insights",
          arguments: { datasetId: "canary-sales", spec: canaryValidSpec },
        },
      }),
    );

    // 10. chart_insights (by { datasetId, spec } invalid with canary spec fields)
    responses.push(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "chart_insights",
          arguments: {
            datasetId: "canary-sales",
            spec: {
              schemaVersion: "1",
              id: "bad-insights-donut",
              datasetId: "canary-sales",
              title: "CANARY_INSIGHTS_TITLE_413",
              type: "donut",
              category: "region",
              value: "margin_pct",
            },
          },
        },
      }),
    );

    // 11. resources/list (model-safe metadata only!)
    responses.push(
      await server.handleMessage({ jsonrpc: "2.0", id: 11, method: "resources/list" }),
    );

    const forbidden = [
      "CANARY_MCP_REGION_774",
      "CANARY_MCP_SECRET_NORTH_991",
      "9182736",
      "9,182,736",
      "4829103",
      "14011839",
      "CANARY_FIELD_LABEL_DIM_101",
      "CANARY_ORIG_COL_DIM_102",
      "CANARY_FIELD_LABEL_MEAS_103",
      "CANARY_ORIG_COL_MEAS_104",
      "CANARY_FIELD_LABEL_PCT_105",
      "CANARY_SOURCE_RESOURCE_LABEL_201",
      "CANARY_SOURCE_MODEL_LABEL_202",
      "CANARY_DATASET_WARNING_MSG_301",
      "CANARY_SPEC_TITLE_401",
      "CANARY_SPEC_DESC_402",
      "CANARY_SERIES_LABEL_403",
      "CANARY_COMBO_TITLE_404",
      "CANARY_COMBO_DESC_405",
      "CANARY_BAR_AXIS_406",
      "CANARY_LINE_AXIS_407",
      "CANARY_INVALID_SPEC_TITLE_408",
      "CANARY_INVALID_SPEC_DESC_409",
      "CANARY_SERIES_KEY_410",
      "CANARY_SERIES_LABEL_411",
      "CANARY_EDITED_TITLE_412",
      "CANARY_INSIGHTS_TITLE_413",
      "CANARY_INSIGHT_LABEL_501",
      "private-east",
      "UNDECLARED_VALUE",
      "uiInsights",
    ];

    for (const [idx, res] of responses.entries()) {
      const serialized = JSON.stringify(res);
      for (const canary of forbidden) {
        expect(serialized, `response #${idx + 1} leaked ${canary}`).not.toContain(canary);
      }
    }

    // Verify allowlisted warning code + declared fieldId ARE preserved while unknown code -> DATA_WARNING
    // and undeclared fieldId is strictly omitted in BOTH content text and structuredContent!
    const barPayload = JSON.parse(
      (barProposeRes.result as { content: [{ text: string }] }).content[0].text,
    );
    expect(barPayload.dataset.warnings).toEqual([
      { code: "mixed-column-types", fieldId: "region" },
      { code: "DATA_WARNING" },
    ]);
    expect(
      (barProposeRes.result as { structuredContent: { dataset: { warnings: unknown } } })
        .structuredContent.dataset.warnings,
    ).toEqual([{ code: "mixed-column-types", fieldId: "region" }, { code: "DATA_WARNING" }]);

    // Verify direct model-safe issue & error helpers also collapse unknown codes and omit undeclared fieldIds.
    const declaredFields = new Set(["region", "revenue"]);
    expect(
      toModelSafeIssues(
        [
          { code: "lint/possible-total-row", fieldId: "region" },
          { code: "private-east", fieldId: "UNDECLARED_VALUE" },
        ],
        "warning",
        declaredFields,
      ),
    ).toEqual([
      {
        code: "lint/possible-total-row",
        message: "A category row may represent a total; separate totals before plotting.",
        fieldId: "region",
      },
      { code: "DATA_WARNING", message: "Data warning." },
    ]);
    expect(
      toModelSafeIssues(
        [{ code: "scatter-same-axes", message: "private-east", fieldId: "region" }],
        "error",
        declaredFields,
      ),
    ).toEqual([
      {
        code: "scatter-same-axes",
        message: "A scatter plot requires two distinct measures for x and y.",
        fieldId: "region",
      },
    ]);
    const safeErr = toModelSafeError(
      {
        code: "CHART_INVALID",
        message: "Leaked private-east",
        retryable: false,
        issues: [
          { code: "private-east", message: "UNDECLARED_VALUE", fieldId: "UNDECLARED_VALUE" },
        ],
      },
      declaredFields,
    );
    expect(JSON.stringify(safeErr)).not.toContain("private-east");
    expect(JSON.stringify(safeErr)).not.toContain("UNDECLARED_VALUE");
    expect(safeErr.issues).toEqual([{ code: "VALIDATION_ISSUE", message: "Validation issue." }]);

    // Confirm authorized UI view DOES still render UI-only titles, labels, warnings, and exact data!
    const uiRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 12,
        method: "resources/read",
        params: { uri: `ui://chartpatch/chart/${barResultId}` },
      }),
    );
    const html = (uiRes.result as { contents: [{ text: string }] }).contents[0].text;
    expect(html).toContain("CANARY_EDITED_TITLE_412");
    expect(html).toContain("CANARY_SPEC_DESC_402");
    expect(html).toContain("CANARY_SERIES_LABEL_403");
    expect(html).toContain("CANARY_FIELD_LABEL_DIM_101");
    expect(html).toContain("CANARY_DATASET_WARNING_MSG_301");
    expect(html).toContain("CANARY_SOURCE_RESOURCE_LABEL_201");
    expect(html).toContain("CANARY_MCP_REGION_774");
    expect(html).toContain("$9,182,736.45");

    // Combo UI view renders both axis labels!
    const comboUiRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 13,
        method: "resources/read",
        params: { uri: `ui://chartpatch/chart/${comboResultId}` },
      }),
    );
    const comboHtml = (comboUiRes.result as { contents: [{ text: string }] }).contents[0].text;
    expect(comboHtml).toContain("CANARY_COMBO_TITLE_404");
    expect(comboHtml).toContain("CANARY_COMBO_DESC_405");
    expect(comboHtml).toContain("CANARY_BAR_AXIS_406");
    expect(comboHtml).toContain("CANARY_LINE_AXIS_407");
  });
});

describe("MCP Apps HTML/XSS safety, LRU eviction, combo axis labels, and chart type rendering", () => {
  it("escapes <script> and <img onerror> payloads across cells, fields, resourceLabel, and insights", async () => {
    const xssPayloadScript = "<script>alert(1)</script>";
    const xssPayloadImg = "<img src=x onerror=alert(1)>";
    const xssDataset: ChartDataset = {
      schemaVersion: "1",
      id: "xss-test",
      fields: [
        {
          id: "region",
          label: `Region ${xssPayloadImg}`,
          type: "string",
          role: "dimension",
          nullable: false,
        },
        {
          id: "revenue",
          label: `Revenue ${xssPayloadScript}`,
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { region: xssPayloadScript, revenue: 125000 },
        { region: xssPayloadImg, revenue: 98000 },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: {
        provider: "custom",
        resourceLabel: `Report ${xssPayloadScript} ${xssPayloadImg}`,
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [{ code: "note", message: `Warn ${xssPayloadImg}` }],
    };

    const server = createChartpatchMcpServer({
      datasets: { "xss-test": xssDataset },
      defaultPrincipal: PRINCIPAL_A,
      createResultId: () => "xss-res",
      computeInsights: (d, s) => ({
        schemaVersion: "1",
        datasetId: d.id,
        specId: s.id,
        uiInsights: [
          {
            id: "i1",
            kind: "leader",
            severity: "info",
            label: `Top ${xssPayloadScript}`,
            value: "$125,000",
            detail: `Leader ${xssPayloadImg}`,
          },
        ],
        modelDescriptors: ["has-leader"],
      }),
    });

    await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "chart_propose",
        arguments: {
          datasetId: "xss-test",
          spec: {
            schemaVersion: "1",
            id: "xss-bar",
            datasetId: "xss-test",
            title: "Safe chart title",
            type: "bar",
            category: "region",
            measures: ["revenue"],
            orientation: "horizontal",
            stacking: "none",
          },
        },
      },
    });

    const readRes = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 2,
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/xss-res" },
      }),
    );
    const content = (
      readRes.result as { contents: [{ uri: string; mimeType: string; text: string }] }
    ).contents[0];
    const html = content.text;

    expect(content.mimeType).toBe(MCP_APP_MIME_TYPE);
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${MCP_APP_CSP}">`);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img ");
    // No inline HTML event handler attributes inside any tag.
    expect(html).not.toMatch(/<[^>]*\son[a-z]+\s*=/i);
    // Only our single static handshake + view-toggle <script> exists.
    expect(html.match(/<script\b/gi)).toHaveLength(1);
    expect(html).toContain("ui/initialize");
    expect(html).toContain("ui/notifications/initialized");
    // Renders SVG marks, exact-value table, insight pills, and view toggle.
    expect(html).toContain("<svg ");
    expect(html).toContain("<rect ");
    expect(html).toContain('<table class="cp-table">');
    expect(html).toContain('data-view-btn="chart"');
    expect(html).toContain('data-view-btn="table"');
  });

  it("renders escaped dual-axis and single-axis titles in combo SVG HTML", () => {
    const dataset: ChartDataset = {
      schemaVersion: "1",
      id: "combo-axes",
      fields: [
        { id: "month", label: "Month", type: "string", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
        {
          id: "margin",
          label: "Margin",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
          aggregation: "avg",
        },
        {
          id: "cost",
          label: "Cost",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { month: "Jan", revenue: 120000, margin: 0.28, cost: 86000 },
        { month: "Feb", revenue: 145000, margin: 0.31, cost: 100000 },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
      warnings: [],
    };

    const dualHtml = renderChartAppHtml({
      schemaVersion: "1",
      resultId: "combo-dual",
      status: "complete",
      dataset,
      spec: {
        schemaVersion: "1",
        id: "combo-dual",
        datasetId: "combo-axes",
        title: "Revenue & Margin",
        type: "combo",
        category: "month",
        barMeasures: ["revenue"],
        lineMeasures: ["margin"],
        dualAxis: true,
        barAxisLabel: 'Revenue & Billings <USD> "left"',
        lineAxisLabel: "Gross Margin & Yield <%> 'right'",
      },
    });
    expect(dualHtml).toContain('data-axis="left"');
    expect(dualHtml).toContain("Revenue &amp; Billings &lt;USD&gt; &quot;left&quot;");
    expect(dualHtml).toContain('data-axis="right"');
    expect(dualHtml).toContain("Gross Margin &amp; Yield &lt;%&gt; &#39;right&#39;");

    const singleHtml = renderChartAppHtml({
      schemaVersion: "1",
      resultId: "combo-single",
      status: "complete",
      dataset,
      spec: {
        schemaVersion: "1",
        id: "combo-single",
        datasetId: "combo-axes",
        title: "Revenue vs Cost",
        type: "combo",
        category: "month",
        barMeasures: ["revenue"],
        lineMeasures: ["cost"],
      },
    });
    expect(singleHtml).toContain('data-axis="left"');
    expect(singleHtml).toContain("Revenue (USD)");
    expect(singleHtml).not.toContain('data-axis="right"');
  });

  it("returns -32002 for unknown resources without leaking existing ids, and enforces LRU cap", async () => {
    let seq = 0;
    const server = createChartpatchMcpServer({
      datasets: { "revenue-by-region": makeRegionalDataset() },
      defaultPrincipal: PRINCIPAL_A,
      maxStoredResults: 2,
      createResultId: () => `lru-${++seq}`,
    });

    for (let i = 1; i <= 3; i++) {
      await server.handleMessage({
        jsonrpc: "2.0",
        id: i,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "revenue-by-region" } },
      });
    }

    // lru-1 was evicted; lru-2 and lru-3 remain.
    const evicted = expectError(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 10,
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/lru-1" },
      }),
    );
    expect(evicted.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);
    expect(JSON.stringify(evicted)).not.toContain("lru-2");
    expect(JSON.stringify(evicted)).not.toContain("lru-3");

    const remaining = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: 11,
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/lru-3" },
      }),
    );
    expect((remaining.result as { contents: [{ text: string }] }).contents[0].text).toContain(
      "<svg ",
    );
  });

  it("renders valid self-contained SVG/HTML for all chart types", () => {
    const timeDataset: ChartDataset = {
      schemaVersion: "1",
      id: "monthly",
      fields: [
        {
          id: "month",
          label: "Month",
          type: "date",
          role: "dimension",
          nullable: false,
          timeGrain: "month",
        },
        {
          id: "rev",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: true,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
        {
          id: "orders",
          label: "Orders",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
          aggregation: "sum",
        },
        { id: "step", label: "Step", type: "string", role: "dimension", nullable: false },
      ],
      rows: [
        { month: "2026-01-01", rev: 100, orders: 10, step: "start" },
        { month: "2026-02-01", rev: null, orders: 15, step: "delta" },
        { month: "2026-03-01", rev: 180, orders: 22, step: "total" },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
      source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
      warnings: [],
    };
    const regDataset = makeRegionalDataset();

    const cases: { dataset: ChartDataset; spec: ChartSpec; expectToken: string }[] = [
      {
        dataset: timeDataset,
        spec: {
          schemaVersion: "1",
          id: "l1",
          datasetId: "monthly",
          title: "Line",
          type: "line",
          x: "month",
          measures: ["rev"],
        },
        expectToken: "<circle ",
      },
      {
        dataset: timeDataset,
        spec: {
          schemaVersion: "1",
          id: "a1",
          datasetId: "monthly",
          title: "Area",
          type: "area",
          x: "month",
          measures: ["orders"],
        },
        expectToken: "<path ",
      },
      {
        dataset: regDataset,
        spec: {
          schemaVersion: "1",
          id: "d1",
          datasetId: "revenue-by-region",
          title: "Donut",
          type: "donut",
          category: "region",
          value: "revenue",
        },
        expectToken: "cp-donut-total",
      },
      {
        dataset: timeDataset,
        spec: {
          schemaVersion: "1",
          id: "sc1",
          datasetId: "monthly",
          title: "Scatter",
          type: "scatter",
          x: "orders",
          y: "rev",
        },
        expectToken: "<circle ",
      },
      {
        dataset: timeDataset,
        spec: {
          schemaVersion: "1",
          id: "k1",
          datasetId: "monthly",
          title: "KPI",
          type: "kpi",
          value: "orders",
          trend: { x: "month", value: "orders" },
        },
        expectToken: "cp-kpi-value",
      },
      {
        dataset: timeDataset,
        spec: {
          schemaVersion: "1",
          id: "c1",
          datasetId: "monthly",
          title: "Combo",
          type: "combo",
          category: "month",
          barMeasures: ["orders"],
          lineMeasures: ["rev"],
          dualAxis: true,
          barAxisLabel: "Orders",
          lineAxisLabel: "Revenue",
        },
        expectToken: "<rect ",
      },
      {
        dataset: regDataset,
        spec: {
          schemaVersion: "1",
          id: "f1",
          datasetId: "revenue-by-region",
          title: "Funnel",
          type: "funnel",
          stage: "region",
          value: "revenue",
        },
        expectToken: "<rect ",
      },
      {
        dataset: timeDataset,
        spec: {
          schemaVersion: "1",
          id: "w1",
          datasetId: "monthly",
          title: "Waterfall",
          type: "waterfall",
          category: "month",
          value: "orders",
          roleField: "step",
        },
        expectToken: "<rect ",
      },
      {
        dataset: timeDataset,
        spec: {
          schemaVersion: "1",
          id: "h1",
          datasetId: "monthly",
          title: "Heatmap",
          type: "heatmap",
          x: "month",
          y: "step",
          value: "orders",
        },
        expectToken: "<rect ",
      },
      {
        dataset: regDataset,
        spec: {
          schemaVersion: "1",
          id: "t1",
          datasetId: "revenue-by-region",
          title: "Table",
          type: "table",
          columns: ["region", "revenue"],
        },
        expectToken: '<table class="cp-table">',
      },
    ];

    for (const c of cases) {
      const html = renderChartAppHtml({
        schemaVersion: "1",
        resultId: c.spec.id,
        status: "complete",
        dataset: c.dataset,
        spec: c.spec,
      });
      expect(html, c.spec.type).toContain(MCP_APP_CSP);
      expect(html, c.spec.type).toContain(c.expectToken);
      expect(html, c.spec.type).toContain('<table class="cp-table">');
      expect(html.match(/<script\b/gi), c.spec.type).toHaveLength(1);
    }
  });
});

describe("Transports: stdio and hardened Streamable HTTP", () => {
  it("completes a full stdio JSON-RPC round trip with default LOCAL_STDIO_PRINCIPAL and unwrapped fromRows", async () => {
    const parsed = fromRows(
      [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
        { region: "Central", revenue: 112000 },
      ],
      { id: "revenue-by-region", source: { resourceLabel: "Regional revenue" } },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error("unexpected");

    const server = createChartpatchMcpServer({
      datasets: { [parsed.value.id]: parsed.value },
      createResultId: () => "stdio-1",
    });

    const input = new PassThrough();
    const output = new PassThrough();
    let collected = "";
    output.on("data", (chunk) => {
      collected += chunk.toString("utf8");
    });

    const handle = serveStdio(server, { input, output });

    // Chunk-split first message to verify line buffering.
    const initLine = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" });
    input.write(initLine.slice(0, 12));
    input.write(`${initLine.slice(12)}\n`);
    // Notification (produces no response).
    input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    // Malformed JSON (produces -32700 parse error).
    input.write("{not valid json\n");
    // Propose + read resource sequentially.
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "revenue-by-region" } },
      })}\n`,
    );
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/stdio-1" },
      })}\n`,
    );
    input.end();

    await handle.done;

    const lines = collected
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines).toHaveLength(4);
    expect(lines[0].id).toBe(1);
    expect(lines[0].result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(lines[1].error.code).toBe(JSONRPC_ERROR_CODES.PARSE_ERROR);
    expect(lines[2].id).toBe(2);
    expect(lines[2].result._meta.ui.resourceUri).toBe("ui://chartpatch/chart/stdio-1");
    expect(lines[3].id).toBe(3);
    expect(lines[3].result.contents[0].mimeType).toBe(MCP_APP_MIME_TYPE);
  });

  it("hardens Streamable HTTP: 401 principal, 403 Origin, 415 Content-Type, 413 streamed body cancel, 400 batch limit", async () => {
    const server = createChartpatchMcpServer({
      datasets: { "revenue-by-region": makeRegionalDataset() },
      // Even when server has defaultPrincipal, HTTP MUST require resolvePrincipal!
      defaultPrincipal: PRINCIPAL_A,
      createResultId: () => "http-1",
    });

    // 1. Missing resolvePrincipal -> 401
    const unconfiguredHandler = createHttpHandler(server, {} as unknown as HttpHandlerOptions);
    const missingAuthRes = await unconfiguredHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(missingAuthRes.status).toBe(401);

    // 2. resolvePrincipal returning null or blank fields -> 401
    const authHandler = createHttpHandler(server, {
      allowedOrigins: ["https://app.chartpatch.dev"],
      allowLocalhostOrigins: true,
      maxBodyBytes: 2048,
      resolvePrincipal(req) {
        const auth = req.headers.get("authorization");
        if (auth === "Bearer valid") return PRINCIPAL_A;
        if (auth === "Bearer blank") return { tenantId: " ", subjectId: "a", scope: "s" };
        return null;
      },
    });

    for (const authHeader of [undefined, "Bearer invalid", "Bearer blank"]) {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (authHeader) headers.authorization = authHeader;
      const res = await authHandler(
        new Request("https://chartpatch.dev/mcp", {
          method: "POST",
          headers,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        }),
      );
      expect(res.status).toBe(401);
    }

    // 3. GET -> 405
    const getRes = await authHandler(new Request("https://chartpatch.dev/mcp", { method: "GET" }));
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("allow")).toBe("POST");

    // 4. Untrusted Origin -> 403; allowlisted & localhost Origin -> 200
    const badOriginRes = await authHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer valid",
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(badOriginRes.status).toBe(403);

    const spoofLocalhostRes = await authHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer valid",
          origin: "http://localhost.evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(spoofLocalhostRes.status).toBe(403);

    const requireOriginHandler = createHttpHandler(server, {
      allowedOrigins: new Set(["https://trusted.example"]),
      requireOrigin: true,
      resolvePrincipal: () => PRINCIPAL_A,
    });
    const noOriginRes = await requireOriginHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(noOriginRes.status).toBe(403);
    const setOriginRes = await requireOriginHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          origin: "https://trusted.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(setOriginRes.status).toBe(200);

    const nullOriginRes = await authHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer valid",
          origin: "null",
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(nullOriginRes.status).toBe(403);

    for (const okOrigin of ["https://app.chartpatch.dev", "http://localhost:3000"]) {
      const okOriginRes = await authHandler(
        new Request("https://chartpatch.dev/mcp", {
          method: "POST",
          headers: {
            authorization: "Bearer valid",
            origin: okOrigin,
            "content-type": "application/json; charset=utf-8",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        }),
      );
      expect(okOriginRes.status).toBe(200);
    }

    // 5. Non-JSON Content-Type -> 415
    for (const ct of [undefined, "text/plain", "application/x-www-form-urlencoded"]) {
      const headers: Record<string, string> = { authorization: "Bearer valid" };
      if (ct) headers["content-type"] = ct;
      const res = await authHandler(
        new Request("https://chartpatch.dev/mcp", {
          method: "POST",
          headers,
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        }),
      );
      expect(res.status).toBe(415);
    }

    // 6. Oversized streamed body WITHOUT Content-Length -> 413 and cancels stream early!
    let chunksPulled = 0;
    let streamCancelled = false;
    const hugeStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled++;
        if (chunksPulled > 50) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(1024).fill(97));
      },
      cancel() {
        streamCancelled = true;
      },
    });
    const streamedRequest = new Request("https://chartpatch.dev/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer valid",
        "content-type": "application/json",
      },
      body: hugeStream,
      duplex: "half",
    } as RequestInit);
    expect(streamedRequest.headers.get("content-length")).toBeNull();
    const hugeRes = await authHandler(streamedRequest);
    expect(hugeRes.status).toBe(413);
    expect(streamCancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(4); // Aborted immediately after exceeding 2048 bytes!

    // 7. Oversized batch (>20) -> 400 with -32600
    const overBatch = Array.from({ length: 21 }, (_, idx) => ({
      jsonrpc: "2.0",
      id: idx + 1,
      method: "ping",
    }));
    const overBatchRes = await authHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer valid",
          "content-type": "application/json",
        },
        body: JSON.stringify(overBatch),
      }),
    );
    expect(overBatchRes.status).toBe(400);
    const overBatchJson = (await overBatchRes.json()) as JsonRpcErrorResponse;
    expect(overBatchJson.error.code).toBe(JSONRPC_ERROR_CODES.INVALID_REQUEST);
    expect(overBatchJson.error.message).toBe("JSON-RPC batch size exceeds limit.");

    // 8. Notification -> 202 Accepted
    const notifRes = await authHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer valid",
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      }),
    );
    expect(notifRes.status).toBe(202);

    // 9. Invalid JSON -> 400 with -32700
    const badJson = await authHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer valid",
          "content-type": "application/json",
        },
        body: "{bad",
      }),
    );
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).error.code).toBe(JSONRPC_ERROR_CODES.PARSE_ERROR);

    // 10. Valid batch request: propose + read
    const batchRes = await authHandler(
      new Request("https://chartpatch.dev/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer valid",
          "content-type": "application/json",
        },
        body: JSON.stringify([
          {
            jsonrpc: "2.0",
            id: "b1",
            method: "tools/call",
            params: { name: "chart_propose", arguments: { datasetId: "revenue-by-region" } },
          },
          {
            jsonrpc: "2.0",
            id: "b2",
            method: "resources/read",
            params: { uri: "ui://chartpatch/chart/http-1" },
          },
        ]),
      }),
    );
    expect(batchRes.status).toBe(200);
    const batchBody = (await batchRes.json()) as JsonRpcSuccessResponse[];
    expect(batchBody).toHaveLength(2);
    expect(batchBody[0]?.id).toBe("b1");
    expect(batchBody[1]?.id).toBe("b2");
    const secondResult = batchBody[1]!.result as { contents: [{ text: string }] };
    expect(secondResult.contents[0].text).toContain("Regional revenue (synthetic)");
  });

  it("fences pending async resolveDataset calls that finish after concurrent eviction or revision superseding", async () => {
    const staleDataset = makeRegionalDataset({
      id: "race-ds",
      rows: [
        { region: "STALE_REVOKED_ROW_CANARY", revenue: 999999 },
        { region: "West", revenue: 100000 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
    });

    type Resolver = (value: ChartDataset | undefined) => void;
    let pendingRead1Resolve: Resolver | null = null;
    let pendingEdit1Resolve: Resolver | null = null;
    let pendingUndoResolve: Resolver | null = null;
    let readCall = 0;
    let editCall = 0;
    let denyNext = false;

    const server = createChartpatchMcpServer({
      defaultPrincipal: PRINCIPAL_A,
      createResultId: () => "race-res-1",
      resolveDataset: async (id, ctx) => {
        if (id !== "race-ds") return undefined;
        if (ctx.operation === "chart_propose") return staleDataset;
        if (ctx.operation === "resources/read") {
          readCall += 1;
          if (readCall === 1) {
            return new Promise<ChartDataset | undefined>((resolve) => {
              pendingRead1Resolve = resolve;
            });
          }
          if (denyNext) throw new ChartpatchError("ACCESS_DENIED");
          return staleDataset;
        }
        if (ctx.operation === "chart_edit") {
          editCall += 1;
          if (editCall === 1) {
            return new Promise<ChartDataset | undefined>((resolve) => {
              pendingEdit1Resolve = resolve;
            });
          }
          if (denyNext) throw new ChartpatchError("ACCESS_DENIED");
          return staleDataset;
        }
        if (ctx.operation === "undo") {
          return new Promise<ChartDataset | undefined>((resolve) => {
            pendingUndoResolve = resolve;
          });
        }
        return staleDataset;
      },
    });

    // 1. Propose result race-res-1.
    expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "p1",
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "race-ds" } },
      }),
    );

    // 2. Start slow resources/read #1 (paused in resolveDataset).
    const read1Promise = server.handleMessage({
      jsonrpc: "2.0",
      id: "r-slow",
      method: "resources/read",
      params: { uri: "ui://chartpatch/chart/race-res-1" },
    });
    await Promise.resolve();
    expect(pendingRead1Resolve).not.toBeNull();

    // 3. Concurrent resources/read #2 hits ACCESS_DENIED and evicts race-res-1.
    denyNext = true;
    const read2Err = expectError(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r-deny",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/race-res-1" },
      }),
    );
    expect(read2Err.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);

    // 4. Slow read #1's resolveDataset now finishes with the old rows -> MUST return RESOURCE_NOT_FOUND and ZERO old rows!
    pendingRead1Resolve!(staleDataset);
    const read1Err = expectError(await read1Promise);
    expect(read1Err.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);
    expect(JSON.stringify(read1Err)).not.toContain("STALE_REVOKED_ROW_CANARY");
    expect(JSON.stringify(read1Err)).not.toContain("999,999");

    // 5. Re-create race-res-1 and test concurrent chart_edit + eviction AND revision superseding.
    denyNext = false;
    expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "p2",
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "race-ds" } },
      }),
    );

    // Slow edit #1 starts at revision 0.
    const slowEditPromise = server.handleMessage({
      jsonrpc: "2.0",
      id: "e-slow",
      method: "tools/call",
      params: {
        name: "chart_edit",
        arguments: { resultId: "race-res-1", edit: { op: "setTitle", value: "Stale Slow Edit" } },
      },
    });
    await Promise.resolve();
    expect(pendingEdit1Resolve).not.toBeNull();

    // Fast edit #2 completes first and advances revision 0 -> 1.
    const fastEdit = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "e-fast",
        method: "tools/call",
        params: {
          name: "chart_edit",
          arguments: {
            resultId: "race-res-1",
            edit: { op: "setTitle", value: "Winning Fast Edit" },
          },
        },
      }),
    );
    expect((fastEdit.result as { isError?: boolean }).isError).toBeUndefined();

    // Slow edit #1 now resolves -> superseded revision MUST fail with RESOURCE_NOT_FOUND without clobbering fast edit!
    pendingEdit1Resolve!(staleDataset);
    const slowEditRes = expectSuccess(await slowEditPromise);
    const slowEditCall = slowEditRes.result as { content: [{ text: string }]; isError?: boolean };
    expect(slowEditCall.isError).toBe(true);
    expect(JSON.parse(slowEditCall.content[0].text).error.code).toBe("RESOURCE_NOT_FOUND");

    // Verify fast edit's title is still intact in authorized HTML.
    const afterRaceRead = expectSuccess(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r-check",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/race-res-1" },
      }),
    );
    const afterRaceHtml = (afterRaceRead.result as { contents: [{ text: string }] }).contents[0]
      .text;
    expect(afterRaceHtml).toContain("Winning Fast Edit");
    expect(afterRaceHtml).not.toContain("Stale Slow Edit");

    // 6. Pending undoResult finishing after concurrent eviction MUST return null.
    const slowUndoPromise = server.undoResult("race-res-1");
    await Promise.resolve();
    expect(pendingUndoResolve).not.toBeNull();

    denyNext = true;
    const evictRead = expectError(
      await server.handleMessage({
        jsonrpc: "2.0",
        id: "r-evict-2",
        method: "resources/read",
        params: { uri: "ui://chartpatch/chart/race-res-1" },
      }),
    );
    expect(evictRead.error.code).toBe(JSONRPC_ERROR_CODES.RESOURCE_NOT_FOUND);

    pendingUndoResolve!(staleDataset);
    expect(await slowUndoPromise).toBeNull();
  });
});

describe("MCP CLI entrypoint (chartpatch-mcp)", () => {
  it("prints --help and --version and rejects unknown options", () => {
    let helpOut = "";
    const helpRes = runCli(["--help"], { output: { write: (s) => (helpOut += s) } });
    expect(helpRes.exitCode).toBe(0);
    expect(helpOut).toContain("chartpatch-mcp");
    expect(helpOut).toContain("demo-regional-revenue");

    let verOut = "";
    const verRes = runCli(["--version"], { output: { write: (s) => (verOut += s) } });
    expect(verRes.exitCode).toBe(0);
    expect(verOut.trim()).toBe(CLI_VERSION);

    let errOut = "";
    const badRes = runCli(["--bogus-flag"], { stderr: { write: (s) => (errOut += s) } });
    expect(badRes.exitCode).toBe(1);
    expect(errOut).toContain("Unknown option");
  });

  it("handles initialize, tools/list, zero-row chart_propose, donut refusal, and resources/read over stdio", async () => {
    expect(Object.keys(createDemoDatasets())).toEqual([
      "demo-regional-revenue",
      "demo-average-revenue",
    ]);

    const input = new PassThrough();
    const lines: string[] = [];
    const output = {
      write(chunk: string) {
        lines.push(chunk);
      },
    };

    const res = runCli(["--demo"], { input, output });
    expect(res.exitCode).toBe(0);
    expect(res.handle).toBeDefined();

    input.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION } })}\n`,
    );
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`);
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "chart_propose", arguments: { datasetId: "demo-regional-revenue" } },
      })}\n`,
    );
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "chart_propose",
          arguments: {
            datasetId: "demo-average-revenue",
            spec: {
              schemaVersion: "1",
              id: "bad-donut",
              datasetId: "demo-average-revenue",
              title: "Bad donut",
              type: "donut",
              category: "region",
              value: "avg_revenue",
            },
          },
        },
      })}\n`,
    );
    input.end();

    await res.handle!.done;
    const responses = lines
      .join("")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as JsonRpcSuccessResponse);
    expect(responses).toHaveLength(4);

    // 1. initialize
    expect((responses[0]!.result as { serverInfo: { name: string } }).serverInfo.name).toBe(
      "chartpatch-mcp",
    );
    // 2. tools/list
    expect(
      (responses[1]!.result as { tools: { name: string }[] }).tools.map((t) => t.name),
    ).toEqual(["chart_propose", "chart_suggest", "chart_edit", "chart_insights"]);
    // 3. zero-row chart_propose: MUST NOT leak any cell values
    const proposeRaw = JSON.stringify(responses[2]);
    expect(proposeRaw).not.toContain("East");
    expect(proposeRaw).not.toContain("125000");
    expect(proposeRaw).not.toContain("125,000");
    expect(proposeRaw).toContain("ui://chartpatch/chart/");
    // 4. donut-not-additive refusal on demo-average-revenue
    const refusalRaw = JSON.stringify(responses[3]);
    expect(refusalRaw).toContain("donut-not-additive");
    expect(refusalRaw).not.toContain("61800");
    expect(refusalRaw).not.toContain("Central");
  });

  describe("--dataset <file.csv>", () => {
    let dir: string;
    beforeAll(() => {
      dir = mkdtempSync(path.join(tmpdir(), "chartpatch-csv-"));
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    const write = (name: string, content: string | Uint8Array) => {
      const file = path.join(dir, name);
      writeFileSync(file, content);
      return file;
    };
    const parse = (text: string) => csvToDataset(text, { id: "t", resourceLabel: "t.csv" });

    it("proposes a chart from a CSV file without leaking cell values", async () => {
      const file = write(
        "Regional sales.CSV",
        '\uFEFFregion,revenue\r\n"CANARY_EAST, upper",987654.25\r\n"CANARY ""WEST""",\r\nCANARY_SOUTH,456789\r\n\r\n',
      );
      const input = new PassThrough();
      const lines: string[] = [];
      const res = runCli(["--dataset", file], { input, output: { write: (s) => lines.push(s) } });
      expect(res.exitCode).toBe(0);
      const call = (id: number, name: string, args: object) =>
        input.write(
          `${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })}\n`,
        );
      input.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION } })}\n`,
      );
      call(2, "chart_propose", {
        datasetId: "Regional-sales",
        spec: {
          schemaVersion: "1",
          id: "sales-bar",
          datasetId: "Regional-sales",
          title: "Revenue by region",
          type: "bar",
          category: "region",
          measures: ["revenue"],
          orientation: "vertical",
          stacking: "none",
        },
      });
      call(3, "chart_suggest", { datasetId: "Regional-sales" });
      input.end();
      await res.handle!.done;

      const responses = lines
        .join("")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as JsonRpcSuccessResponse);
      expect(responses).toHaveLength(3);
      expect(JSON.stringify(responses[1])).toContain("ui://chartpatch/chart/");
      for (const response of responses.slice(1)) {
        expect((response.result as { isError?: boolean }).isError).not.toBe(true);
        const raw = JSON.stringify(response);
        for (const canary of ["CANARY", "987654", "987,654", "456789", "456,789"]) {
          expect(raw).not.toContain(canary);
        }
      }
    });

    it("parses quotes, line endings, blank lines, and empty cells", () => {
      const ds = parse(
        'name,note,amount\n"Acme, Inc.","said ""hi""",10\r\n"two\nlines",,\nplain,"",2.5\n\n\n',
      );
      expect(ds.rows).toEqual([
        { name: "Acme, Inc.", note: 'said "hi"', amount: "10" },
        { name: "two\nlines", note: null, amount: null },
        { name: "plain", note: null, amount: "2.5" },
      ]);
      expect(ds.fields.map((f) => [f.id, f.type, f.role])).toEqual([
        ["name", "string", "dimension"],
        ["note", "string", "dimension"],
        ["amount", "decimal", "measure"],
      ]);
      expect(ds.completeness).toMatchObject({ returnedRows: 3, totalRows: 3 });
    });

    it("does not guess units and keeps leading zeros", () => {
      const ds = parse("zip,price,share,revenue\n01234,$10,12%,5\n00501,$20,8%,6\n");
      expect(ds.fields.map((f) => f.type)).toEqual(["string", "string", "string", "decimal"]);
      for (const field of ds.fields) {
        expect(field.unit).toBeUndefined();
        expect(field.currency).toBeUndefined();
        expect(field.percentScale).toBeUndefined();
      }
      expect(ds.rows[0]).toMatchObject({ zip: "01234", price: "$10", share: "12%" });
    });

    it.each([
      ["empty", "", "The file is empty"],
      ["header only", "region,revenue\n", "no data rows"],
      ["missing field", "a,b\n1,2\nSECRET\n", "Line 3: expected 2 fields but found 1."],
      ["extra field", 'a,b\n"x\ny",2\nSECRET,2,3\n', "Line 4: expected 2 fields but found 3."],
      ["unclosed quote", 'a,b\n1,"SECRET\n', "Line 2: a quoted field is never closed."],
      ["text after a quote", 'a,b\n1,"SECRET"x\n', "Line 2: unexpected text"],
      ["quote inside a field", 'a,b\n1,SEC"RET\n', "Line 2: a field that contains quotes"],
      ["unnamed column", "a,\n1,2\n", "Column 2 has no name"],
      ["repeated column", "a,b,a\n1,2,3\n", 'Column 3 repeats the name "a".'],
      ["reserved column", "a,__proto__\n1,2\n", "reserved key"],
      ["not UTF-8", Uint8Array.from([0x61, 0x0a, 0xe9, 0x0a]), "not UTF-8 text"],
    ])("exits with code 1 for a malformed file: %s", (_name, content, message) => {
      const file = write("bad.csv", content);
      let stdout = "";
      let stderr = "";
      const res = runCli(["--dataset", file], {
        output: { write: (s) => (stdout += s) },
        stderr: { write: (s) => (stderr += s) },
      });
      expect(res).toEqual({ exitCode: 1 });
      expect(stdout).toBe("");
      expect(stderr).toContain(`Invalid CSV in ${file}: `);
      expect(stderr).toContain(message);
      expect(stderr).not.toContain("SEC");
    });

    it("exits with code 1 for a missing file", () => {
      let stderr = "";
      const res = runCli(["--dataset", path.join(dir, "missing.csv")], {
        stderr: { write: (s) => (stderr += s) },
      });
      expect(res.exitCode).toBe(1);
      expect(stderr).toContain("ENOENT");
    });
  });
});
