import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { type Failure, V01_PACKAGES } from "./release-scope.ts";

interface BuiltItem {
  name: string;
  meta?: { version?: string };
  dependencies?: string[];
  registryDependencies?: string[];
}

/** Check both ways a client can read registry metadata: the catalog and individual items. */
export function checkBuiltRegistry(
  dir: string,
  names: string[],
  version: string,
  wantedOrigin?: string,
) {
  const failures: Failure[] = [];
  const origins = new Set<string>();
  const published = new Set<string>(V01_PACKAGES);
  const fail = (check: string, message: string) => failures.push({ check, message });

  function checkItem(item: BuiltItem, label: string) {
    if (item.meta?.version !== version)
      fail("registry", `${label}: meta.version is ${item.meta?.version}, packages are ${version}`);
    for (const dep of item.dependencies ?? []) {
      const at = dep.lastIndexOf("@");
      const name = at > 0 ? dep.slice(0, at) : dep;
      if (name.startsWith("@chartpatch/") && !published.has(name))
        fail("scope", `${label} depends on ${name}, outside the v0.1 registry scope`);
    }
    for (const dep of item.registryDependencies ?? []) {
      if (/^https?:\/\//i.test(dep)) {
        if (URL.canParse(dep)) origins.add(new URL(dep).origin);
        else fail("registry", `${label}: invalid registry dependency URL ${dep}`);
      }
    }
  }

  const manifest = path.join(dir, "registry.json");
  if (existsSync(manifest)) {
    const catalog = JSON.parse(readFileSync(manifest, "utf8")) as { items: BuiltItem[] };
    for (const item of catalog.items) checkItem(item, `registry.json (${item.name})`);
  } else fail("registry", "registry.json: not built (run pnpm registry:build)");

  for (const name of names) {
    const file = path.join(dir, `${name}.json`);
    if (existsSync(file)) checkItem(JSON.parse(readFileSync(file, "utf8")), name);
    else fail("registry", `${name}: not built (run pnpm registry:build)`);
  }
  if (origins.size > 1)
    fail("registry", `registry dependencies use several origins: ${[...origins].join(", ")}`);
  const [origin] = origins;
  if (wantedOrigin) {
    if (!origin)
      fail("registry", `no dependency URL establishes the requested origin ${wantedOrigin}`);
    else if (origin !== new URL(wantedOrigin).origin)
      fail("registry", `registry was built for ${origin}, expected ${wantedOrigin}`);
  }
  return { origin, failures };
}
