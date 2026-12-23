import { readFileSync } from "node:fs";
import path from "node:path";

const registryRoot = path.resolve(process.cwd(), "../../registry/chartpatch");

/** Read the canonical block source shown on detail pages (server only). */
export function blockSource(block: string): string {
  return readFileSync(path.join(registryRoot, block, `${block}.tsx`), "utf8");
}
