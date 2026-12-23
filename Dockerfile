# Minimal production image for the single-process live reference (SPEC.md §21.3).
# The in-memory session store assumes exactly one process; do not scale horizontally.
FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY . .
ARG CHARTPATCH_REGISTRY_ORIGIN
ARG CHARTPATCH_SITE_URL
ARG RAILWAY_PUBLIC_DOMAIN
RUN pnpm install --frozen-lockfile && pnpm build:site

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
