/** The CLI version the consumer smoke test passed with. Do not show an untested command. */
export const SHADCN_TESTED = "4.23.0";

/** Canonical production origin for Chartpatch docs and the served registry. */
export const PRODUCTION_ORIGIN = "https://chartpatch.dev";

/** Where this build serves the registry. `pnpm build:site` inlines the deployed origin. */
export const registryOrigin = () =>
  (process.env.NEXT_PUBLIC_CHARTPATCH_REGISTRY_ORIGIN || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );

export const RUNNERS = { npx: "npx", pnpm: "pnpm dlx" } as const;
export type Runner = keyof typeof RUNNERS;

const shadcnAdd = (runner: Runner, target: string) =>
  `${RUNNERS[runner]} shadcn@${SHADCN_TESTED} add ${target}`;

export const registryItemUrl = (item: string, origin: string = registryOrigin()) =>
  `${origin}/r/${item}.json`;

/** One command, nothing to configure: the item is addressed by its registry URL. */
export function urlInstallCommand(
  item: string,
  runner: Runner = "npx",
  origin: string = registryOrigin(),
) {
  return shadcnAdd(runner, registryItemUrl(item, origin));
}

/** Install by name. Resolves only after `namespaceConfig` is in the project's components.json. */
export function installCommand(item: string, runner: Runner = "npx") {
  return shadcnAdd(runner, `@chartpatch/${item}`);
}

/** The `registries` entry, as it appears inside components.json. */
export function namespaceConfig(origin: string = registryOrigin()) {
  return `"registries": { "@chartpatch": "${origin}/r/{name}.json" }`;
}

/** The same entry as a complete JSON snippet to merge into components.json. */
export function namespaceSnippet(origin: string = registryOrigin()) {
  return `{\n  "registries": {\n    "@chartpatch": "${origin}/r/{name}.json"\n  }\n}`;
}
