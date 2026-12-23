import type { BlockExample } from "@/lib/examples";
import { installCommand, namespaceConfig, urlInstallCommand } from "@/lib/install";

/** Install section shared by the Markdown twins: the one-command URL form, then the namespace. */
function installMarkdown(item: string): string[] {
  return [
    "## Install",
    "",
    "One command, nothing to configure:",
    "",
    "```bash",
    urlInstallCommand(item),
    "```",
    "",
    `Or register the namespace once in \`components.json\` (\`${namespaceConfig()}\`) and install by name:`,
    "",
    "```bash",
    installCommand(item),
    "```",
  ];
}

/** Markdown twin of a gallery detail page; also the "Copy page as Markdown" text. */
export function chartPageMarkdown(ex: BlockExample): string {
  return [
    `# ${ex.title} (\`${ex.name}\`)`,
    "",
    ex.summary,
    "",
    ...installMarkdown(ex.name),
    "",
    "## Use",
    "",
    "```tsx",
    usageSnippet(ex),
    "```",
    "",
    "## Mapping rules",
    "",
    ...ex.rules.map((r) => `- ${r}`),
    "",
    `Supported variants: ${ex.variants.map((v) => `\`${v}\``).join(", ")}.`,
    "",
    "## Example spec",
    "",
    "```json",
    JSON.stringify(ex.spec, null, 2),
    "```",
    "",
    `Example data: \`fixtures/datasets/${ex.dataset.id}.json\` (synthetic).`,
    "",
  ].join("\n");
}

/** The "Copy prompt for AI" text: install command, dataset contract, minimal example. */
export function aiPrompt(ex: BlockExample): string {
  return [
    `Add the Chartpatch ${ex.title.toLowerCase()} block to this React project.`,
    "",
    `1. Run: ${urlInstallCommand(ex.name)}`,
    `2. Alternative: in components.json add ${namespaceConfig()} and run: ${installCommand(ex.name)}`,
    '3. Pass a ChartDataset (schemaVersion "1"; fields with id, label, type, role, nullable, and unit/currency for money; rows keyed by field id; completeness; source) and a ChartSpec. Validate data on the server; never invent rows.',
    `4. Example:\n${usageSnippet(ex)}`,
    `Spec for this block:\n${JSON.stringify(ex.spec)}`,
    `Rules: ${ex.rules.join(" ")}`,
  ].join("\n");
}

export function componentName(block: string) {
  return block
    .split("-")
    .map((p) => p[0]!.toUpperCase() + p.slice(1))
    .join("");
}

export function usageSnippet(ex: BlockExample) {
  const c = componentName(ex.name);
  return `import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { ${c} } from "@/components/chartpatch/${ex.name}/${ex.name}";

export function Example({ dataset, spec }: { dataset: ChartDataset; spec: ChartSpec }) {
  return <${c} dataset={dataset} spec={spec} />;
}`;
}
