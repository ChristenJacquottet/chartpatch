/**
 * Writes the published JSON Schemas to `schemas/v1/<name>.json`.
 * Run with `pnpm --filter @chartpatch/agent schemas` after changing a runtime schema.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serializeJsonSchema, toJsonSchemas } from "../src/index.js";

const outDir = fileURLToPath(new URL("../schemas/v1/", import.meta.url));
mkdirSync(outDir, { recursive: true });
for (const [name, schema] of Object.entries(toJsonSchemas())) {
  writeFileSync(`${outDir}${name}.json`, serializeJsonSchema(schema));
  console.log(`wrote schemas/v1/${name}.json`);
}
