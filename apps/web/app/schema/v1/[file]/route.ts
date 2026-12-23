import { readFileSync } from "node:fs";
import path from "node:path";
import { JSON_SCHEMA_NAMES } from "@chartpatch/agent";

export const dynamic = "force-static";

const dir = path.resolve(process.cwd(), "../../packages/agent/schemas/v1");

export function generateStaticParams() {
  return JSON_SCHEMA_NAMES.map((name) => ({ file: `${name}.json` }));
}

/** Published JSON Schemas (SPEC.md §8, §14.6), generated from the Zod schemas in @chartpatch/agent. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const name = file.replace(/\.json$/, "");
  if (!(JSON_SCHEMA_NAMES as readonly string[]).includes(name))
    return new Response("Not found\n", { status: 404 });
  return new Response(readFileSync(path.join(dir, `${name}.json`), "utf8"), {
    headers: {
      "content-type": "application/schema+json; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
