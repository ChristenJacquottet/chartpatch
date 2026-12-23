import { readFileSync } from "node:fs";
import { CHART_TYPES, LINT_CODES, PALETTES, SUPPORTED_VARIANTS } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import {
  chartSystemPrompt,
  chartToolDescription,
  JSON_SCHEMA_NAMES,
  serializeJsonSchema,
  toJsonSchema,
  toJsonSchemas,
} from "../src/index.js";
import { packageRoot } from "./helpers.js";

describe("toJsonSchemas", () => {
  const schemas = toJsonSchemas();

  it("generates every published schema", () => {
    expect(Object.keys(schemas).sort()).toEqual([...JSON_SCHEMA_NAMES].sort());
    for (const schema of Object.values(schemas)) {
      expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      expect(schema).not.toHaveProperty("$id");
      expect(typeof schema.title).toBe("string");
    }
  });

  it("matches the committed files (run `pnpm --filter @chartpatch/agent schemas`)", () => {
    for (const name of JSON_SCHEMA_NAMES) {
      const committed = readFileSync(`${packageRoot}schemas/v1/${name}.json`, "utf8");
      expect(committed, name).toBe(serializeJsonSchema(schemas[name]));
    }
  });

  it("encodes the discriminated tool result and strict input", () => {
    const result = schemas["chart-tool-result"] as { oneOf: { properties: object }[] };
    expect(result.oneOf).toHaveLength(3);
    const input = schemas["chart-tool-input"] as {
      additionalProperties: boolean;
      required: string[];
      properties: Record<string, unknown>;
    };
    expect(input.additionalProperties).toBe(false);
    expect(input.required).toEqual(["datasetId"]);
    expect(Object.keys(input.properties)).toEqual(["datasetId", "spec", "preferredType"]);
  });

  it("can inline everything for consumers without $ref support", () => {
    const inline = JSON.stringify(
      toJsonSchema("chart-tool-input", { refs: false, target: "draft-7" }),
    );
    expect(inline).not.toContain("$ref");
    expect(inline).toContain("draft-07");
  });
});

describe("generated instructions", () => {
  const description = chartToolDescription();

  it("lists every chart type with its supported variants", () => {
    for (const type of CHART_TYPES) {
      const line = description.split("\n").find((l) => l.startsWith(`- \`${type}\``));
      expect(line, type).toBeDefined();
      for (const v of SUPPORTED_VARIANTS[type]) expect(line).toContain(`\`${v}\``);
    }
    for (const p of PALETTES) expect(description).toContain(`\`${p}\``);
    for (const code of Object.values(LINT_CODES)) expect(description).toContain(code);
  });

  it("tells the model it never supplies rows", () => {
    expect(description).toMatch(/Never supply, invent, or copy data rows/);
    expect(chartSystemPrompt()).toMatch(/never rows/);
    expect(chartSystemPrompt({ toolName: "plot" })).toContain("`plot` tool");
  });
});
