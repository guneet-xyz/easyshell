FROM node:22-alpine AS build
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /src

COPY . .

# Deploy a standalone production tree from pnpm-lock.yaml so all direct and
# transitive versions (and workspace security overrides) are locked and all
# node_modules symlinks stay self-contained inside /deps.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    CI=true pnpm --filter @easyshell/migrator --prod --legacy deploy --frozen-lockfile /deps

FROM node:22-alpine AS runtime
WORKDIR /src

COPY --from=build /deps/package.json package.json
COPY --from=build /deps/node_modules ./node_modules
COPY drizzle drizzle
COPY drizzle.config.ts drizzle.config.ts
COPY packages/db/schema.ts packages/db/schema.ts

ENTRYPOINT ["./node_modules/.bin/drizzle-kit", "migrate"]
