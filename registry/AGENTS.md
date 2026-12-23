# Registry source

Canonical source for every installable block. Consumers copy these files and own them; the docs app renders the same files through the `@/components/chartpatch/*` alias. Never keep a second copy for screenshots or examples. SPEC.md §11–§12.

## Layout

- `items.ts`: the manifest (name, type, title, description, docs, files, meta such as `variants`).
- `chartpatch/<item>/<file>.tsx`: source. Installs to `components/chartpatch/<item>/<file>.tsx` in the consumer.
- `package.json`: the npm dependencies blocks may import, with versions. The build derives each item's `dependencies` and `registryDependencies` from its imports.

## Import rules

- Import shadcn primitives from `@/components/ui/<name>` (becomes a shadcn registry dependency).
- Import other Chartpatch items from `@/components/chartpatch/<item>/<file>` (becomes a pinned internal dependency).
- Import `cn` from `@/lib/utils`. No relative imports, no `@/registry/...`, no workspace-only paths.
- Logic belongs in `@chartpatch/react` or `@chartpatch/core`; blocks hold readable Recharts JSX and layout.
- Keep `accessibilityLayer` on, give every chart a title, description, and table view, and honor reduced motion.

## Commands

```bash
pnpm registry:build          # → apps/web/public/r/*.json (generated; never edit) and root registry.json
pnpm registry:validate
pnpm test:consumer           # install into clean Next.js and Vite apps from packed artifacts
```

To add an item, follow `.agents/skills/add-registry-item/SKILL.md`.
