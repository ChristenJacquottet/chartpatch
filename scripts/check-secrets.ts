/**
 * A17 secret isolation (SPEC.md §17.1, §19.3): scan production client bundles, generated registry
 * JSON, and packed fixtures for privileged material. Reads build output: run after
 * `pnpm build && pnpm registry:build` (CI does), or use `just check-secrets`, which builds first.
 *
 * Fails on: secret environment variable names or values, bearer tokens, server-only module markers,
 * trusted-auth fields, and PEM keys. Synthetic fixture tokens are allowed only under
 * fixtures/thoughtspot and never in client assets.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const TARGETS = [
  { dir: "apps/web/.next/static", label: "client bundle" },
  { dir: "apps/web/public", label: "public assets (incl. registry JSON)" },
];
const PATTERNS: [string, RegExp][] = [
  [
    "secret env name",
    /THOUGHTSPOT_(TRUSTED_AUTH_SECRET|DEV_TOKEN)|CHARTPATCH_SESSION_SECRET|CHARTPATCH_STARTER_TOKEN|AI_GATEWAY_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY/,
  ],
  ["bearer token", /Bearer\s+[A-Za-z0-9._~+/-]{16,}/],
  ["trusted-auth field", /"secret_key"\s*:/],
  ["server module", /@chartpatch\/thoughtspot\/server|chartpatch-server-only/],
  ["PEM key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["identity HMAC key material", /createHmac\(/],
];
const secretValues = [
  "THOUGHTSPOT_TRUSTED_AUTH_SECRET",
  "THOUGHTSPOT_DEV_TOKEN",
  "CHARTPATCH_SESSION_SECRET",
  "AI_GATEWAY_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "CHARTPATCH_STARTER_TOKEN",
]
  .map((k) => process.env[k])
  .filter((v): v is string => typeof v === "string" && v.length >= 8);

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const problems: string[] = [];
let scanned = 0;
for (const t of TARGETS) {
  const abs = path.join(root, t.dir);
  if (!existsSync(abs)) {
    problems.push(
      `${t.dir} does not exist. The scan reads build output: run \`pnpm build && pnpm registry:build\` first, or \`just check-secrets\`, which does both.`,
    );
    continue;
  }
  for (const file of walk(abs).filter((f) => /\.(js|json|html|css|txt|map)$/.test(f))) {
    const text = readFileSync(file, "utf8");
    scanned++;
    for (const [name, re] of PATTERNS)
      if (re.test(text)) problems.push(`${t.label}: ${path.relative(root, file)} contains ${name}`);
    for (const v of secretValues)
      if (text.includes(v))
        problems.push(
          `${t.label}: ${path.relative(root, file)} contains a configured secret value`,
        );
  }
}
if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join("\n"));
  process.exit(1);
}
console.log(`✓ No privileged material in ${scanned} client and public files.`);
