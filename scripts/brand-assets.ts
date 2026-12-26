/**
 * Write the brand files from their one source, apps/web/lib/brand/art.ts: the SVGs in docs/brand/
 * and the site's tab icon. apps/web/test/brand.test.ts fails when they are out of date.
 *
 * Usage: pnpm brand:assets
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { appIcon, brandFiles } from "../apps/web/lib/brand/svg.ts";

const root = path.resolve(import.meta.dirname, "..");
const files: Record<string, string> = { "apps/web/app/icon.svg": appIcon(22) };
for (const [name, svg] of Object.entries(brandFiles())) files[`docs/brand/${name}`] = svg;

for (const [name, svg] of Object.entries(files)) {
  const target = path.join(root, name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, svg);
}
console.log(`Wrote ${Object.keys(files).length} brand files.`);
