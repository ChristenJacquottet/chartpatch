# Chartpatch development commands. Run `just` to list recipes.
# Each recipe wraps the pnpm script named in SPEC.md §21.1.

default:
    @just --list

install:
    pnpm install --frozen-lockfile

# Docs, gallery, and registry server on http://localhost:3000 (fixture mode).
dev:
    pnpm dev

lint:
    pnpm lint

typecheck:
    pnpm typecheck

test:
    pnpm test

test-e2e:
    pnpm test:e2e

# Install blocks into clean Next.js and Vite projects from packed artifacts (slow; needs network).
test-consumer mode="namespace":
    pnpm test:consumer --mode {{mode}}

test-live:
    pnpm test:live

build:
    pnpm build

registry:
    pnpm registry:build
    pnpm registry:validate

# Fast checks to run before every commit: format and lint, types, unit tests.
check: lint typecheck test

# Release hygiene: versions, licenses, EULA, notices, trademark wording, then the secret scan.
# Needs `pnpm build && pnpm registry:build` first.
release-check:
    pnpm release:check

# A17 secret scan of the production client bundle and public files. Builds first, because the
# scan reads build output (`pnpm check:secrets` alone fails on a fresh checkout).
check-secrets:
    pnpm build
    pnpm registry:build
    pnpm check:secrets
