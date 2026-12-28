import registry from "../../../../registry.json";

export interface BlockManifestInfo {
  files: string[];
  dependencies: string[];
  registryDependencies: string[];
}

interface RawRegistryItem {
  name: string;
  dependencies?: string[];
  registryDependencies?: string[];
  files?: { path: string; target?: string }[];
}

const ITEMS_BY_NAME = new Map<string, RawRegistryItem>(
  (registry.items as RawRegistryItem[]).map((item) => [item.name, item]),
);

function normalizeRegistryDep(dep: string): string {
  const withoutRef = dep.split("#")[0] ?? dep;
  const parts = withoutRef.split("/");
  return parts[parts.length - 1] ?? withoutRef;
}

/** Read exact files added, npm packages, and registry dependencies directly from registry.json. */
export function getBlockManifest(itemName: string): BlockManifestInfo {
  const entry = ITEMS_BY_NAME.get(itemName);
  if (!entry) {
    return { files: [], dependencies: [], registryDependencies: [] };
  }
  return {
    files: (entry.files ?? []).map((f) => f.target ?? f.path),
    dependencies: [...(entry.dependencies ?? [])],
    registryDependencies: (entry.registryDependencies ?? []).map(normalizeRegistryDep),
  };
}
