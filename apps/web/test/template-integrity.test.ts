import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const templatesRoot = path.join(repoRoot, "templates");

interface TemplateSpec {
  name: string;
  requiredFiles: readonly string[];
  expectedChartpatchDeps: readonly string[];
  hasComponentsJson: boolean;
  requireChartpatchDevOrigin: boolean;
}

const TEMPLATES: readonly TemplateSpec[] = [
  {
    name: "nextjs-ai-sdk-starter",
    requiredFiles: [
      "package.json",
      "README.md",
      ".env.example",
      ".gitignore",
      "tsconfig.json",
      "next.config.ts",
      "vitest.config.ts",
      "postcss.config.mjs",
      "src/app/globals.css",
      "src/app/layout.tsx",
      "src/app/page.tsx",
      "src/app/api/chat/route.ts",
      "src/components/starter-chat.tsx",
      "src/lib/providers.ts",
      "src/lib/starter.ts",
      "test/replay-leak.test.ts",
    ],
    expectedChartpatchDeps: [
      "@chartpatch/core",
      "@chartpatch/react",
      "@chartpatch/agent",
      "@chartpatch/ai-sdk",
    ],
    hasComponentsJson: false,
    requireChartpatchDevOrigin: false,
  },
  {
    name: "vite-react-dashboard",
    requiredFiles: [
      "package.json",
      "components.json",
      "README.md",
      ".gitignore",
      "index.html",
      "vite.config.ts",
      "tsconfig.json",
      "vitest.config.ts",
      "src/index.css",
      "src/main.tsx",
      "src/App.tsx",
      "src/data/fixtures.ts",
      "src/components/chart-card.tsx",
      "src/components/dashboard.tsx",
      "test/dashboard.test.ts",
    ],
    expectedChartpatchDeps: ["@chartpatch/core", "@chartpatch/react"],
    hasComponentsJson: true,
    requireChartpatchDevOrigin: true,
  },
  {
    name: "assistant-ui-chat",
    requiredFiles: [
      "package.json",
      "components.json",
      "README.md",
      ".env.example",
      ".gitignore",
      "tsconfig.json",
      "next.config.ts",
      "postcss.config.mjs",
      "vitest.config.ts",
      "src/app/globals.css",
      "src/app/layout.tsx",
      "src/app/page.tsx",
      "src/app/api/chat/route.ts",
      "src/app/api/chat/[...path]/route.ts",
      "src/components/analytics-chat.tsx",
      "src/lib/scripted-turns.ts",
      "src/lib/chat-server.ts",
      "test/chat-contract.test.ts",
    ],
    expectedChartpatchDeps: [
      "@chartpatch/core",
      "@chartpatch/react",
      "@chartpatch/agent",
      "@chartpatch/assistant-ui",
    ],
    hasComponentsJson: true,
    requireChartpatchDevOrigin: true,
  },
];

const IGNORED_DIRS = new Set(["node_modules", ".next", "dist", "coverage"]);

const SECRET_TOKEN_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /Bearer\s+[A-Za-z0-9._~+/-]{16,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

function checkTypeScriptSyntax(filePath: string): string[] {
  const source = readFileSync(filePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    fileName: filePath,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: filePath.endsWith(".tsx") ? ts.JsxEmit.ReactJSX : ts.JsxEmit.Preserve,
    },
  });

  return (transpiled.diagnostics ?? [])
    .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
    .map((diagnostic) => {
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
      return `${path.basename(filePath)}: ${message}`;
    });
}

function resolveWorkspaceTypeEntry(pkgDir: string, distRel: string, srcRel: string): string {
  const distPath = path.join(repoRoot, "packages", pkgDir, distRel);
  if (existsSync(distPath)) return distPath;
  return path.join(repoRoot, "packages", pkgDir, srcRel);
}

const WORKSPACE_PACKAGE_PATHS: Record<string, string[]> = {
  "@chartpatch/core": [resolveWorkspaceTypeEntry("core", "dist/index.d.ts", "src/index.ts")],
  "@chartpatch/core/adapters": [
    resolveWorkspaceTypeEntry("core", "dist/adapters/index.d.ts", "src/adapters/index.ts"),
  ],
  "@chartpatch/react": [resolveWorkspaceTypeEntry("react", "dist/index.d.ts", "src/index.ts")],
  "@chartpatch/react/renderer": [
    resolveWorkspaceTypeEntry("react", "dist/renderer/index.d.ts", "src/renderer/index.ts"),
  ],
  "@chartpatch/agent": [resolveWorkspaceTypeEntry("agent", "dist/index.d.ts", "src/index.ts")],
  "@chartpatch/ai-sdk": [resolveWorkspaceTypeEntry("ai-sdk", "dist/index.d.ts", "src/index.ts")],
  "@chartpatch/assistant-ui": [
    resolveWorkspaceTypeEntry("assistant-ui", "dist/index.d.ts", "src/index.ts"),
  ],
};

const WORKSPACE_RESOLVER_PROBES = [
  path.join(repoRoot, "apps/web/__template_typecheck_probe__.ts"),
  path.join(repoRoot, "packages/ai-sdk/__template_typecheck_probe__.ts"),
  path.join(repoRoot, "packages/assistant-ui/__template_typecheck_probe__.ts"),
  path.join(repoRoot, "packages/react/__template_typecheck_probe__.ts"),
  path.join(repoRoot, "__template_typecheck_probe__.ts"),
];

const VIRTUAL_CSS_AMBIENT_SOURCE = 'declare module "*.css";\n';

function typecheckTemplate(templateDir: string): string[] {
  const tsconfigPath = path.join(templateDir, "tsconfig.json");
  const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (configFile.error) {
    return [ts.flattenDiagnosticMessageText(configFile.error.messageText, "\n")];
  }

  const parsedConfig = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    templateDir,
    undefined,
    tsconfigPath,
  );

  // Collect application + test source files (skip build-only vite.config.ts / vitest.config.ts
  // whose Vite plugins are standalone template devDependencies not installed in the monorepo).
  const rootNames = walkFiles(templateDir).filter((filePath) => {
    if (!filePath.endsWith(".ts") && !filePath.endsWith(".tsx")) return false;
    const rel = path.relative(templateDir, filePath).replace(/\\/g, "/");
    return rel.startsWith("src/") || rel.startsWith("test/") || rel === "next.config.ts";
  });

  const virtualCssEnvPath = path.join(templateDir, "__template_css_env__.d.ts");
  const normalizedVirtualCssEnvPath = path.normalize(virtualCssEnvPath);

  const relativeWorkspacePaths: Record<string, string[]> = {};
  for (const [specifier, targets] of Object.entries(WORKSPACE_PACKAGE_PATHS)) {
    relativeWorkspacePaths[specifier] = targets.map((target) => {
      const rel = path.relative(templateDir, target).replace(/\\/g, "/");
      return rel.startsWith(".") ? rel : `./${rel}`;
    });
  }

  const compilerOptions: ts.CompilerOptions = {
    ...parsedConfig.options,
    noEmit: true,
    incremental: false,
    skipLibCheck: true,
    paths: {
      ...(parsedConfig.options.paths ?? {}),
      ...relativeWorkspacePaths,
    },
    typeRoots: [
      path.join(repoRoot, "node_modules/@types"),
      path.join(repoRoot, "apps/web/node_modules/@types"),
    ],
  };

  const probeOptions: ts.CompilerOptions = {
    ...compilerOptions,
    paths: undefined,
  };

  const baseHost = ts.createCompilerHost(compilerOptions, true);
  const resolutionCache = ts.createModuleResolutionCache(
    templateDir,
    (fileName) => (baseHost.useCaseSensitiveFileNames() ? fileName : fileName.toLowerCase()),
    compilerOptions,
  );

  const host: ts.CompilerHost = {
    ...baseHost,
    fileExists(fileName) {
      if (path.normalize(fileName) === normalizedVirtualCssEnvPath) return true;
      return baseHost.fileExists(fileName);
    },
    readFile(fileName) {
      if (path.normalize(fileName) === normalizedVirtualCssEnvPath) {
        return VIRTUAL_CSS_AMBIENT_SOURCE;
      }
      return baseHost.readFile(fileName);
    },
    getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile) {
      if (path.normalize(fileName) === normalizedVirtualCssEnvPath) {
        return ts.createSourceFile(fileName, VIRTUAL_CSS_AMBIENT_SOURCE, languageVersion, true);
      }
      return baseHost.getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
    },
    resolveModuleNameLiterals(moduleLiterals, containingFile, redirectedReference, options) {
      return moduleLiterals.map((literal) => {
        const moduleName = literal.text;
        const primary = ts.resolveModuleName(
          moduleName,
          containingFile,
          options,
          baseHost,
          resolutionCache,
          redirectedReference,
        );
        if (primary.resolvedModule) return primary;

        const isBareSpecifier =
          !moduleName.startsWith(".") &&
          !moduleName.startsWith("@/") &&
          !path.isAbsolute(moduleName);
        if (isBareSpecifier) {
          for (const probeFile of WORKSPACE_RESOLVER_PROBES) {
            const fallback = ts.resolveModuleName(moduleName, probeFile, probeOptions, baseHost);
            if (fallback.resolvedModule) return fallback;
          }
        }
        return primary;
      });
    },
  };

  const program = ts.createProgram({
    rootNames: [...rootNames, virtualCssEnvPath],
    options: compilerOptions,
    host,
  });

  return ts
    .getPreEmitDiagnostics(program)
    .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
    .map((diagnostic) => {
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
      if (!diagnostic.file || diagnostic.start === undefined) {
        return `TS${diagnostic.code}: ${message}`;
      }
      const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
      const rel = path.relative(templateDir, diagnostic.file.fileName).replace(/\\/g, "/");
      return `${rel}:${line + 1}:${character + 1} TS${diagnostic.code}: ${message}`;
    });
}

for (const template of TEMPLATES) {
  const templateDir = path.join(templatesRoot, template.name);

  describe(`templates/${template.name} integrity`, () => {
    it("contains every required standalone template file", () => {
      for (const relPath of template.requiredFiles) {
        expect(existsSync(path.join(templateDir, relPath)), `Missing ${relPath}`).toBe(true);
      }
    });

    it("has a valid standalone package.json with published @chartpatch/* ranges and zero workspace or ThoughtSpot refs", () => {
      const raw = readFileSync(path.join(templateDir, "package.json"), "utf8");
      const pkg = JSON.parse(raw) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };

      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
      expect(raw).not.toContain("workspace:");
      expect(raw.toLowerCase()).not.toContain("@thoughtspot/");

      for (const [name, version] of Object.entries(allDeps)) {
        expect(version, `${name} must not use workspace protocol`).not.toMatch(/^workspace:/);
        expect(name, "must not depend on @thoughtspot packages").not.toMatch(/^@thoughtspot\//);
      }

      for (const name of template.expectedChartpatchDeps) {
        const range = pkg.dependencies?.[name];
        expect(range, `Missing dependency ${name}`).toBeDefined();
        expect(range).toMatch(/^\^?0\.1\.0-preview\.\d+$/);
      }
    });

    if (template.hasComponentsJson) {
      it("configures components.json with the @chartpatch registry at https://chartpatch.dev", () => {
        const raw = readFileSync(path.join(templateDir, "components.json"), "utf8");
        const cfg = JSON.parse(raw) as {
          registries?: Record<string, unknown>;
        };
        expect(cfg.registries?.["@chartpatch"]).toBe("https://chartpatch.dev/r/{name}.json");
      });
    }

    if (template.requireChartpatchDevOrigin) {
      it("uses https://chartpatch.dev in README and has zero stale chartpatch.vercel.app URLs", () => {
        const readme = readFileSync(path.join(templateDir, "README.md"), "utf8");
        expect(readme).toContain("https://chartpatch.dev");

        for (const filePath of walkFiles(templateDir)) {
          const text = readFileSync(filePath, "utf8");
          const relPath = path.relative(templateDir, filePath);
          expect(text, `${relPath} must not reference chartpatch.vercel.app`).not.toContain(
            "chartpatch.vercel.app",
          );
        }
      });
    }

    it("has zero TypeScript syntax errors across all .ts and .tsx files", () => {
      const tsFiles = walkFiles(templateDir).filter(
        (filePath) => filePath.endsWith(".ts") || filePath.endsWith(".tsx"),
      );
      expect(tsFiles.length).toBeGreaterThan(0);

      const allErrors: string[] = [];
      for (const filePath of tsFiles) {
        allErrors.push(...checkTypeScriptSyntax(filePath));
      }
      expect(allErrors).toEqual([]);
    });

    it("passes full TypeScript semantic typechecking against workspace @chartpatch/* types", () => {
      const diagnostics = typecheckTemplate(templateDir);
      expect(diagnostics).toEqual([]);
    }, 30_000);
  });
}

describe("templates/nextjs-ai-sdk-starter security & replay-leak contracts", () => {
  const templateDir = path.join(templatesRoot, "nextjs-ai-sdk-starter");

  it("enforces replay-leak protection in starter.ts and verifies both zero-leak and positive control in replay-leak.test.ts", () => {
    const starterSource = readFileSync(path.join(templateDir, "src/lib/starter.ts"), "utf8");
    const testSource = readFileSync(path.join(templateDir, "test/replay-leak.test.ts"), "utf8");

    expect(starterSource).toMatch(/convertToModelMessages\([^)]*,\s*\{\s*tools\s*\}\)/);
    expect(starterSource).toContain("wrapLanguageModel");

    // Zero-leak assertion
    expect(testSource).toMatch(/expect\(\s*leakedCells\([^)]*\)\s*\)\.toEqual\(\[\]\)/);
    // Positive control calling convertToModelMessages without `{ tools }`
    expect(testSource).toMatch(/convertToModelMessages\([^,)]+\)/);
    expect(testSource.toLowerCase()).toContain("positive control");
  });

  it("keeps .env.example free of secret-looking tokens", () => {
    const envExample = readFileSync(path.join(templateDir, ".env.example"), "utf8");

    for (const pattern of SECRET_TOKEN_PATTERNS) {
      expect(envExample).not.toMatch(pattern);
    }

    const secretKeys = [
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "GEMINI_API_KEY",
      "AI_GATEWAY_API_KEY",
      "CHARTPATCH_STARTER_TOKEN",
    ];
    for (const key of secretKeys) {
      const match = envExample.match(new RegExp(`^${key}=(.*)$`, "m"));
      expect(match, `Expected ${key}= in .env.example`).not.toBeNull();
      expect(match?.[1]?.trim(), `${key} must be empty in .env.example`).toBe("");
    }
  });
});

describe("templates/assistant-ui-chat security & contract invariants", () => {
  const templateDir = path.join(templatesRoot, "assistant-ui-chat");

  it("keeps .env.example free of secret-looking tokens", () => {
    const envExample = readFileSync(path.join(templateDir, ".env.example"), "utf8");

    for (const pattern of SECRET_TOKEN_PATTERNS) {
      expect(envExample).not.toMatch(pattern);
    }

    const match = envExample.match(/^CHARTPATCH_CHAT_API_TOKEN=(.*)$/m);
    expect(match, "Expected CHARTPATCH_CHAT_API_TOKEN= in .env.example").not.toBeNull();
    expect(match?.[1]?.trim(), "CHARTPATCH_CHAT_API_TOKEN must be empty in .env.example").toBe("");
  });

  it("enforces server-only boundary and summarizeChartToolResult zero-row checks", () => {
    const serverSource = readFileSync(path.join(templateDir, "src/lib/chat-server.ts"), "utf8");
    const routeSource = readFileSync(path.join(templateDir, "src/app/api/chat/route.ts"), "utf8");
    const testSource = readFileSync(path.join(templateDir, "test/chat-contract.test.ts"), "utf8");

    expect(serverSource).toContain('import "server-only"');
    expect(serverSource).toContain("summarizeChartToolResult");
    expect(routeSource).toContain('import "server-only"');
    expect(testSource).toContain("summarizeChartToolResult");
    expect(testSource).toContain("donut-not-additive");
  });
});

describe("templates/vite-react-dashboard contract invariants", () => {
  const templateDir = path.join(templatesRoot, "vite-react-dashboard");

  it("uses parseDataset, useChartEditor, useChartModel, and ChartRenderer and tests semantic refusal", () => {
    const fixturesSource = readFileSync(path.join(templateDir, "src/data/fixtures.ts"), "utf8");
    const cardSource = readFileSync(
      path.join(templateDir, "src/components/chart-card.tsx"),
      "utf8",
    );
    const testSource = readFileSync(path.join(templateDir, "test/dashboard.test.ts"), "utf8");

    expect(fixturesSource).toContain("parseDataset");
    expect(cardSource).toContain("useChartEditor");
    expect(cardSource).toContain("useChartModel");
    expect(cardSource).toContain("ChartRenderer");
    expect(testSource).toContain("donut-not-additive");
    expect(testSource).toContain("ChartHistory");
  });
});
