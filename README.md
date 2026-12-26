# easyshell

[![CI](https://github.com/guneet-xyz/easyshell/actions/workflows/ci.yml/badge.svg)](https://github.com/guneet-xyz/easyshell/actions/workflows/ci.yml)

**easyshell** is an interactive, browser-based platform for learning, practicing, and mastering Linux, Bash, shell scripting, and system administration in real sandboxed containers. Try it live at **[easyshell.sh](https://easyshell.sh)**.

## Quick Links

- [Product Features & Routes](#product-features--routes)
- [Problem Library](#problem-library)
- [Architecture](#architecture)
- [Local Development](#local-development)
- [Environment Variables](#environment-variables)
- [Scripts & Testing](#scripts--testing)
- [Documentation](#documentation)

---

## Product Features & Routes

- **Interactive Browser PTY Terminals:** Full `xterm.js` raw PTY sessions over WebSockets (with line-mode fallback), built-in `man`/`apropos`/help pages across sandbox images, **Reset Sandbox** container reset, a live monospace font & size selector (`Geist Mono`, `JetBrains Mono`, `Fira Code`, `IBM Plex Mono`, `Source Code Pro`, `System Mono`; `11–22px`, persisted in `localStorage` and synced across tabs), and **Light / Dark / Gruvbox** themes spanning the UI and 16-color ANSI terminal palette.
- **Dual Container Grading:**
  - `script` grading — runs submitted shell scripts inside isolated containers across public and hidden testcases, verifying `stdout`, `stderr`, exit codes, and `/home` filesystem diffs.
  - `live_verify` grading — evaluates live container state via out-of-container stdin-piped `verify.sh` scripts (or in-container `verify_command`) and returns weighted check-by-check scores.
- **Anonymous Guest Sessions ("Try Now"):** Launch live terminals, submit solutions, and start mock exams immediately without signing in via Better Auth anonymous sessions; sign in later with Email magic links (Amazon SES) or GitHub / Google / Discord OAuth to keep your progress.
- **Structured Learning & Certification Prep:** Curated skill series, weighted 5-domain **LFCS** and **CKAD** syllabus tracking with domain study guides, rotating UTC Daily Challenges with streak tracking, and Free Timed Mock Exams with domain score reports.
- **Navigation, UX & Observability:** Global **`Cmd+K` / `Ctrl+K` Quick Jump** palette (searching problems, series, tracks, study guides, and pages), context-aware **Previous/Next** problem navigation (series, track, or catalog order), explicit spoiler confirmation before revealing hints or Wiki editorials, learner profiles with activity heatmaps and editing, in-app **Report a Bug** (pre-filling a GitHub Issue with sanitized diagnostic context and a per-tab `ES-XXXXXX` Correlation ID), admin runner and telemetry consoles, and an optional internal Prometheus `/metrics` HTTP endpoint.

### Key Routes

| Route                                | Purpose                                                                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                  | Landing page with interactive terminal preview and featured tracks                                                                                                                                                 |
| `/browse`                            | Personalized Progress Hub (or Starter Hub), Up Next recommendations, Daily Challenge card, and URL-synced search, Status, Difficulty, 26-tag, Series, Track, Runtime, and Grading filters, sorting, and pagination |
| `/problems/[problemSlug]`            | Problem workspace with live PTY terminal, Reset Sandbox, context-aware Previous/Next navigation, spoiler-guarded hints, submission history, and live environment evaluation                                        |
| `/series`, `/series/[slug]`          | Directory of all 19 curated topic series (composed many-to-many into Certification Tracks) with section progress and quick-jump navigation                                                                         |
| `/tracks`, `/tracks/[slug]`          | Weighted 5-domain **LFCS** (`20/10/25/25/20`, 67% pass) and **CKAD** (`20/20/15/25/20`, 66% pass) certification syllabus trackers                                                                                  |
| `/exams`, `/exams/[attemptId]`       | Free Timed Mock Exams: **LFCS** (`120m` 15-task Full / `45m` 6-task Quick, 67% pass) and **CKAD** (`120m` 15-task Full / `45m` 5-task Quick, 66% pass), with domain-weighted score reports                         |
| `/daily`                             | Rotating UTC Daily Challenge, streak tracker, recent 5-day archive, and shareable results                                                                                                                          |
| `/wiki`, `/wiki/[slug]`              | 170 active problem editorials and 10 domain study guides (5 LFCS + 5 CKAD), with full-text search                                                                                                                  |
| `/profile/[username]`, `/settings`   | Public learner profile (activity heatmap, difficulty breakdown, tracks/series progress, exam summary, recent submissions) and profile, theme, terminal font, and prompt settings                                   |
| `/admin/runners`, `/admin/telemetry` | Admin consoles for runner provisioning, runtime label management, instant-cutover token rotation/revocation, and 7d/30d activation funnel, feature, & lab-friction telemetry                                       |

---

## Problem Library

All problems, series, and wiki content live in [`packages/problems/`](packages/problems/README.md):

- **170 active problems** (62 Easy, 83 Medium, 25 Hard; plus 24 soft-retired legacy labs preserved for historical submission lookups):
  - **70 core `alpine-shell` problems** — BusyBox `sh` on Alpine 3.21 (`script` grading)
  - **39 Linux Systems `linux-container` labs** — unprivileged Ubuntu 24.04 containers (`live_verify` grading)
  - **8 Production SRE Incidents `linux-container` labs** — Ubuntu 24.04 incident triage labs (`live_verify` grading, including 5 isolated multi-service sidecar labs)
  - **28 `linux-systemd` Firecracker KVM microVM labs** — Ubuntu 24.04 with real PID 1 `systemd` (`live_verify` grading over vsock: 8 systemd operations labs, 8 Linux Storage/LVM/XFS/ext4 labs, 6 Linux Networking/Firewall/NAT/Netplan/tcpdump/Chrony labs, and 6 Linux Kernel/Journald/`at`/Podman+Quadlet labs; see `scripts/build-vm-agent-disk.sh` and [`docs/protocol/vm-agent.md`](docs/protocol/vm-agent.md))
  - **25 Kubernetes `k8s-cluster` Firecracker KVM microVM labs** — 100% airgapped single-node `k3s` clusters (`live_verify` grading over vsock, 5 labs per official CNCF CKAD domain: multi-container/adapter Pods, parallel Jobs, CronJobs, static & dynamic PVCs, Deployment rollouts/rollbacks/canary splits, offline Helm v4 & Kustomize overlays, OOMKilled/Pending triage, API migration, HTTP/TCP/exec/startup probes & multi-container logs, ConfigMaps/Secrets, ResourceQuotas/LimitRanges, CRDs, RBAC, ServiceAccount tokens, `fsGroup` & capabilities, ClusterIP/NodePort/Headless CoreDNS/ExternalName Services, Ingress, and live `kube-router` ingress & egress NetworkPolicies)
- **19 topic series** (`packages/problems/data/series.ts`, composed many-to-many into Certification Tracks): _Shell Basics_, _File Management_, _Text Surgery_, _Data Wrangling_, _Log Detective_, _Talking to Servers_, _Archive Janitor_, _Secrets & Integrity_, _Linux Essential Tools_, _Linux Users & Permissions_, _Linux Systemd & Operations_, _Linux Networking & Firewalls_, _Linux Storage & LVM_, _Production SRE Incidents_, _Kubernetes Workloads & Storage_, _Kubernetes Deployments & Packaging_, _Kubernetes Observability & Debugging_, _Kubernetes Config & Security_, and _Kubernetes Services & Networking_.
- **26 canonical tags** (`packages/problems/schema.ts`, 1–4 tags per problem): `shell-basics`, `scripting`, `files`, `text-processing`, `regex`, `json`, `csv`, `logs`, `archives`, `encoding`, `http`, `networking`, `storage`, `permissions`, `users`, `processes`, `services`, `scheduling`, `operations`, `security`, `troubleshooting`, `git`, `lfcs`, `ckad`, `kubernetes`, `helm`.
- **180 active Wiki pages** (`packages/problems/data/wiki/`): 170 active problem editorials plus **10 domain study guides** (5 LFCS + 5 CKAD).

### Problem Layout

Each problem lives under `packages/problems/data/problems/<slug>/`:

- `config.ts` — Problem metadata, `runtime`, `terminal_mode`, `grading_mode`, optional `resource_limits`, `testcases`, and `tests` (validated against `packages/problems/schema.ts`).
- `page.md` — Problem statement (`# Problem Statement` and `# Instructions`).
- `hints/1.md` … `hints/N.md` — Optional sequential progressive hints.
- `testcases/<id>/` — Fixture files copied into the container for each testcase (at least one public testcase).
- `verify.sh` / `Dockerfile.extra` — Optional verifier script (piped over stdin for `live_verify` labs) and extra image layers.

See [`packages/problems/README.md`](packages/problems/README.md) for authoring rules and local build/test workflows.

---

## Architecture

EasyShell splits its web UI, control plane, and container execution engine across dedicated services communicating over typed tRPC APIs and authenticated WebSocket tunnels.

```mermaid
flowchart LR
  Browser["Browser (Next.js UI + xterm.js PTY)"]
  Website["Website\napps/website (:3000)\n+ optional /metrics"]
  Coordinator["Coordinator\napps/coordinator (:4100)\ntRPC + /ws/terminal"]
  PG[("PostgreSQL\nDrizzle ORM")]
  Runner["Runner Pool\napps/runner (:4200)\nSQLite + Docker socket"]
  Containers["Sandboxed Problem Containers\napps/entrypoint (Go PTY + line sockets)"]

  Browser <-->|HTTP / WS /ws/terminal| Website
  Website <-->|tRPC + WS Proxy| Coordinator
  Website <--> PG
  Coordinator <--> PG
  Coordinator <-->|tRPC + WS Bridge| Runner
  Runner <-->|Docker API + pty.sock| Containers
```

### Monorepo Layout

#### Apps (`apps/`)

| App                | Role                                                                                                                                                                    | Docs                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `apps/website`     | Next.js 16 frontend, Better Auth, standalone server with `/ws/terminal` WebSocket proxy and optional Prometheus `/metrics` server                                       | [`apps/website/README.md`](apps/website/README.md)         |
| `apps/coordinator` | Central tRPC HTTP control plane (`:4100`), submission queue poller, runtime-aware runner picker, WebSocket PTY gateway, watchdogs, and sweepers                         | [`apps/coordinator/README.md`](apps/coordinator/README.md) |
| `apps/runner`      | Docker execution engine (`:4200`), owns `/var/run/docker.sock`, embedded SQLite job state (`better-sqlite3`), PTY WebSocket bridge, and per-container resource clamping | [`apps/runner/README.md`](apps/runner/README.md)           |
| `apps/entrypoint`  | Go (`1.23.6`) entrypoint compiled into every testcase image, serving raw PTY (`pty.sock` via `creack/pty`) and line-mode (`main.sock`) Unix sockets                     | [`apps/entrypoint/README.md`](apps/entrypoint/README.md)   |
| `apps/migrator`    | One-shot container that runs `drizzle-kit migrate` before application services start                                                                                    | [`apps/migrator/Dockerfile`](apps/migrator/Dockerfile)     |
| `apps/e2e`         | Vitest + Testcontainers end-to-end suite booting real PostgreSQL, Coordinator, and Runner processes                                                                     | [`TESTING.md`](TESTING.md)                                 |

#### Packages (`packages/`)

| Package             | Role                                                                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db`       | Shared Drizzle ORM PostgreSQL schema (`easyshell_*` tables) and anonymous-account cleanup utilities                                            |
| `packages/problems` | 170 active problems (plus 24 soft-retired), 19 topic series, 180 active wiki pages, Zod config schemas, and Docker image build/test/cache CLIs |
| `packages/logger`   | Shared structured Pino logger (`@easyshell/logger`)                                                                                            |
| `packages/utils`    | Shared build and process execution helpers (`@easyshell/utils`)                                                                                |

For protocol details, failure handling, and multi-runtime pool configuration (`alpine-shell`, `linux-container`, `linux-systemd`, `docker-dind`, `k8s-cluster`), see [`docs/protocol/coordinator-runner.md`](docs/protocol/coordinator-runner.md) and [`docs/multi-runtime-runners.md`](docs/multi-runtime-runners.md).

---

## Local Development

### Prerequisites

- **Node.js** `22.14.0` (e.g. `nvm install 22.14.0`)
- **pnpm** `10.33.0` (managed via `corepack enable`)
- **Docker** (with Docker Compose v2)
- **Go** `1.23.6` (only required for editing `apps/entrypoint` or running `gofmt` via `format:check`)
- **Infisical CLI** (used by root `dev:*`, `db:migrate`, and `docker:*` scripts; alternatively export the required environment variables directly)

### Quick Start with Docker Compose

1. Enable Corepack and install workspace dependencies:

   ```sh
   corepack enable
   pnpm install
   ```

2. Create the external Docker network shared by the Compose stack and sandbox containers:

   ```sh
   docker network create easyshell
   ```

3. Make sure your `dev` secrets are available via Infisical (or environment variables). At minimum, Compose needs `DATABASE_URL` plus auth configuration (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and at least one sign-in method for non-guest logins).

4. Build and start the stack:

   ```sh
   pnpm run docker:build
   pnpm run docker:up
   ```

   `docker:up` boots the base services:
   - `migrator` — runs `drizzle-kit migrate` and exits; application services wait for it.
   - `coordinator` — HTTP control plane on `http://localhost:4100`.
   - `website` — Next.js app on `http://localhost:3000`.

5. Runners are behind the `runners` Compose profile and do not start by default. To boot the full local stack including two pre-seeded runners (`runner` on `:4200` and `runner-2`):

   ```sh
   pnpm run docker:up:full
   ```

   > **Warning:** Starting runners without seeding their database rows first causes a 60s auth-backoff loop. Always run `pnpm run dev:seed-runners` (automatically included in `docker:up:full`) before starting runners directly.

To run only database migrations via Docker:

```sh
pnpm run docker:migrate
```

### Running Services Directly (Non-Docker)

```sh
pnpm run cache            # generate website problem cache
pnpm run db:migrate       # apply Drizzle migrations
pnpm run dev:website      # start Next.js dev server on :3000
```

Build and start Coordinator and Runner directly from their packages:

```sh
pnpm --filter @easyshell/problems run cache:coordinator
pnpm --filter @easyshell/coordinator run dev
pnpm --filter @easyshell/runner run dev
```

### Published Images

Each release publishes application images for the website, coordinator, runner and migrator. Only the latest 2 versions of each application image stay available on `cr.guneet.dev`. See [Releases](docs/releases.md#application-images) for the tags and how to build an older version, and [Deployment](docs/deployment.md) for how to run them.

---

## Environment Variables

All service environment variables are validated with `@t3-oss/env-core` and Zod. See [`docs/deployment.md#runtime-environment`](docs/deployment.md#runtime-environment) for production rollout examples.

### Website (`apps/website/src/env.ts` & `apps/website/src/server/standalone.ts`)

| Variable                                      | Required                   | Description                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                | Yes                        | PostgreSQL connection string                                                                                                                                                                                                                                                                                                             |
| `BETTER_AUTH_SECRET`                          | Yes                        | Better Auth signing secret (at least 32 characters)                                                                                                                                                                                                                                                                                      |
| `BETTER_AUTH_URL`                             | Yes                        | Public website URL for auth callbacks and magic-link URLs                                                                                                                                                                                                                                                                                |
| `COORDINATOR_URL`                             | Yes                        | Coordinator HTTP API URL reachable from the website server                                                                                                                                                                                                                                                                               |
| `WEBSITE_TOKEN`                               | Yes                        | Shared bearer token for website → coordinator RPCs (must match coordinator)                                                                                                                                                                                                                                                              |
| `ADMIN_EMAILS`                                | Yes                        | Comma-separated email addresses granted `/admin/*` access                                                                                                                                                                                                                                                                                |
| `COORDINATOR_PUBLIC_URL`                      | No                         | Public URL for browser PTY WebSockets (defaults to same-origin `/ws/terminal` proxy)                                                                                                                                                                                                                                                     |
| `TRUSTED_PROXIES`                             | No (required behind proxy) | Comma-separated reverse-proxy IPs or CIDRs (e.g. `127.0.0.1,10.0.0.0/8`) trusted for `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` resolution. **Required behind reverse proxies or Cloudflare** for per-IP rate limiting; when unset, forwarded headers are ignored and IP rate limits fail closed into a shared fallback bucket |
| `EMAIL_FROM`                                  | No                         | Amazon SES sender address; enables magic-link email sign-in when set (uses standard `AWS_*` credentials)                                                                                                                                                                                                                                 |
| `AWS_REGION`                                  | No                         | Amazon SES region (default: `us-east-1`)                                                                                                                                                                                                                                                                                                 |
| `SES_CONFIGURATION_SET`                       | No                         | Optional Amazon SES configuration set for sign-in emails                                                                                                                                                                                                                                                                                 |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | No                         | Optional Discord OAuth credentials (enabled when both are set)                                                                                                                                                                                                                                                                           |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`   | No                         | Optional GitHub OAuth credentials (enabled when both are set)                                                                                                                                                                                                                                                                            |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`   | No                         | Optional Google OAuth credentials (enabled when both are set)                                                                                                                                                                                                                                                                            |
| `POSTHOG_HOST` / `NEXT_PUBLIC_POSTHOG_KEY`    | No                         | Optional PostHog analytics host (`/ph` proxy) and public key                                                                                                                                                                                                                                                                             |
| `NEXT_PUBLIC_APP_URL`                         | No                         | Optional public app URL exposed to client components                                                                                                                                                                                                                                                                                     |
| `METRICS_PORT`                                | No                         | Port for the internal Prometheus `/metrics` HTTP server in the standalone server (disabled when unset)                                                                                                                                                                                                                                   |
| `STARTUP_PROBE_TIMEOUT_MS`                    | No                         | Bounded startup probe window (ms) in the standalone server for PostgreSQL and Coordinator reachability retries before failing fast (default: `15000`)                                                                                                                                                                                    |
| `SKIP_STARTUP_PROBES`                         | No                         | Set to `true` or `1` to skip standalone startup probes in isolated single-container smoke tests (default: `false`; keep disabled in production)                                                                                                                                                                                          |
| `SKIP_ENV_VALIDATION`                         | No                         | Set to `1` or `true` to bypass env checks during Docker image builds                                                                                                                                                                                                                                                                     |

### Coordinator (`apps/coordinator/src/env.ts`)

| Variable                   | Required         | Description                                                                                                                                                                                                                         |
| -------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`             | Yes              | PostgreSQL connection string                                                                                                                                                                                                        |
| `WEBSITE_TOKEN`            | Yes              | Bearer token matching website `WEBSITE_TOKEN`                                                                                                                                                                                       |
| `COORDINATOR_SECRET_KEY`   | Yes (production) | 64-character hex string (32 bytes, e.g. `openssl rand -hex 32`) for AES-256-GCM encryption of runner secrets. **Required when `NODE_ENV=production`** (fails fast at startup and refuses plaintext envelopes); optional in dev/test |
| `COORDINATOR_PORT`         | No               | Listen port (default: `4100`)                                                                                                                                                                                                       |
| `MAX_ATTEMPTS`             | No               | Maximum dispatch retry attempts per testcase (default: `3`)                                                                                                                                                                         |
| `MAX_IN_FLIGHT_DISPATCHES` | No               | Maximum concurrent in-flight queue-poller dispatches (default: `16`)                                                                                                                                                                |
| `STARTUP_PROBE_TIMEOUT_MS` | No               | Bounded startup probe window in ms for PostgreSQL reachability retries before failing fast (default: `15000`)                                                                                                                       |
| `SKIP_STARTUP_PROBES`      | No               | Set to `true` or `1` to skip startup probes (default: `false`; keep disabled in production)                                                                                                                                         |
| `LOG_LEVEL`                | No               | `trace`, `debug`, `info`, `warn`, `error`, or `fatal` (default: `info`)                                                                                                                                                             |
| `NODE_ENV`                 | No               | `development`, `production`, or `test` (default: `development`)                                                                                                                                                                     |

### Runner (`apps/runner/src/env.ts`)

| Variable                                     | Required | Description                                                                                                                   |
| -------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `RUNNER_ID`                                  | Yes      | Server-issued runner ID from `/admin/runners` (or `dev:seed-runners`)                                                         |
| `RUNNER_TOKEN`                               | Yes      | Server-issued bearer token (shown once on creation or rotation)                                                               |
| `RUNNER_NAME`                                | Yes      | Human-readable runner label                                                                                                   |
| `RUNNER_PUBLIC_URL`                          | Yes      | URL the coordinator uses to call this runner                                                                                  |
| `COORDINATOR_URL`                            | Yes      | Coordinator HTTP API URL                                                                                                      |
| `RUNNER_HOST`                                | No       | Bind address for the HTTP/WebSocket server (e.g. `100.106.99.23` to bind only a Tailscale interface; defaults to wildcard)    |
| `RUNNER_PORT`                                | No       | Listen port (default: `4200`)                                                                                                 |
| `RUNNER_REGION`                              | No       | Optional region tag reported to the coordinator                                                                               |
| `RUNNER_LABELS`                              | No       | JSON object of custom labels reported on heartbeat (default: `{}`)                                                            |
| `RUNNER_RUNTIME_LABELS`                      | No       | Comma-separated runtimes advertised on heartbeat (e.g. `alpine-shell,linux-container` or `linux-systemd`)                     |
| `RUNNER_MAX_MEMORY_MB`                       | No       | Hard per-container memory ceiling in MiB (default: `256`, range `32–65536`)                                                   |
| `RUNNER_MIN_FREE_MEM_MB`                     | No       | Minimum host free RAM floor in MiB reserved for host stability before admitting workloads (non-negative int, default: `512`)  |
| `RUNNER_MEM_WARMUP_TTL_MS`                   | No       | Short TTL in ms for runner warmup memory reservations on newly admitted workloads (positive int, default: `15000`)            |
| `RUNNER_MAX_CPUS`                            | No       | Hard per-container CPU ceiling (default: `0.5`, range `0.05–64`)                                                              |
| `RUNNER_MAX_SUBMISSION_TIMEOUT_MS`           | No       | Max submission timeout in ms (default: `120000`)                                                                              |
| `RUNNER_MAX_EXEC_TIMEOUT_MS`                 | No       | Max terminal exec timeout in ms (default: `30000`)                                                                            |
| `RUNNER_ALLOW_BRIDGE_NETWORK`                | No       | Allow containers to request `network_mode: "bridge"` (`true`/`false`, default: `false`)                                       |
| `DOCKER_REGISTRY`                            | No       | Image registry prefix (e.g. `cr.guneet.dev`); uses local images when unset                                                    |
| `WORKING_DIR`                                | No       | Scratch directory for sessions/submissions (default: `/tmp/easyshell`)                                                        |
| `SUBMISSION_MAX_CONCURRENCY`                 | No       | Max concurrent submission containers (default: `4`)                                                                           |
| `SESSION_MAX_CONCURRENCY`                    | No       | Max concurrent terminal session containers (default: `64`)                                                                    |
| `RUNNER_RUNTIME_SESSION_CAPS`                | No       | Optional JSON map of per-runtime session concurrency caps, e.g. `'{"k8s-cluster": 6}'` (default: `{}`)                        |
| `RUNNER_RUNTIME_SUBMISSION_CAPS`             | No       | Optional JSON map of per-runtime submission concurrency caps, e.g. `'{"k8s-cluster": 2}'` (default: `{}`)                     |
| `FIRECRACKER_SNAPSHOT_ENABLED`               | No       | Enable Firecracker warm VM snapshot caching and fast restore (`true`/`false`, default: `false`)                               |
| `FIRECRACKER_SNAPSHOT_RUNTIMES`              | No       | Comma-separated Firecracker runtimes eligible for VM snapshots (`k8s-cluster` and/or `linux-systemd`, default: `k8s-cluster`) |
| `FIRECRACKER_SNAPSHOT_MAX_ENTRIES`           | No       | Max cached Firecracker snapshot entries retained under LRU eviction (positive integer, default: `12`)                         |
| `FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS` | No       | Max Firecracker snapshot builder VMs running at once across all images (`1`-`16`, default: `1`)                               |
| `FIRECRACKER_SNAPSHOT_DIR`                   | No       | Optional directory override for cached Firecracker snapshots (default: `<FIRECRACKER_POOL_DIR>/snapshots`)                    |
| `SESSION_IDLE_TIMEOUT_MS`                    | No       | Idle inactivity reaper timeout in ms (default: `900000` / 15 min)                                                             |
| `RUNNER_DB_PATH`                             | No       | Embedded SQLite path (default: `/var/lib/easyshell-runner/runner.db`)                                                         |
| `STARTUP_PROBE_TIMEOUT_MS`                   | No       | Bounded startup probe window in ms for Docker daemon and Coordinator retries before failing fast (`15000`)                    |
| `SKIP_STARTUP_PROBES`                        | No       | Set to `true` or `1` to skip startup probes in isolated single-container smoke tests (default: `false`)                       |
| `LOG_LEVEL`                                  | No       | `trace`, `debug`, `info`, `warn`, `error`, or `fatal` (default: `info`)                                                       |
| `NODE_ENV`                                   | No       | `development`, `production`, or `test` (default: `development`)                                                               |

### Problems CLI (`packages/problems/env.ts`)

| Variable                | Required | Description                                                                               |
| ----------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `WORKING_DIR`           | No       | Scratch directory for image builds/tests (default: `/tmp/easyshell`)                      |
| `PARALLEL_LIMIT`        | No       | Max parallel Docker builds/tests (default: `5`)                                           |
| `SKIP_SUBMISSION_TESTS` | No       | When set, `test` validates problem configs, series, and wiki without running Docker tests |

---

## Scripts & Testing

### Root Workspace Scripts (`package.json`)

| Command                     | Description                                                                  |
| --------------------------- | ---------------------------------------------------------------------------- |
| `pnpm run cache`            | Regenerate the website problem cache (`@easyshell/problems` `cache:website`) |
| `pnpm run db:migrate`       | Run Drizzle migrations in `drizzle/` via Infisical `dev`                     |
| `pnpm run dev:seed-runners` | Seed local dev runner rows (`scripts/dev-seed-runner.ts`)                    |
| `pnpm run dev:website`      | Start the Next.js dev server via Infisical `dev`                             |
| `pnpm run docker:build`     | Build local Docker Compose images                                            |
| `pnpm run docker:migrate`   | Run the one-off `migrator` Compose service                                   |
| `pnpm run docker:up`        | Start `migrator`, `coordinator`, and `website` in Docker Compose             |
| `pnpm run docker:up:full`   | Start the base stack, seed dev runners, and start `runner` + `runner-2`      |
| `pnpm run format:check`     | Check Prettier and `gofmt -l -s .` formatting                                |
| `pnpm run format:write`     | Format the entire repository with Prettier and `gofmt -w -s .`               |
| `pnpm run lint`             | Run TypeScript (`lint:tsc`) and Website ESLint (`lint:next`) checks          |
| `pnpm test`                 | Run all Vitest unit tests (`coordinator`, `runner`, `logger`, `website`)     |
| `pnpm run test:coverage`    | Run unit tests with coverage gates on `coordinator` and `runner`             |
| `pnpm run test:e2e`         | Run the Testcontainers E2E suite in `apps/e2e` (requires Docker)             |
| `pnpm run test:watch`       | Run Vitest in watch mode for `coordinator` and `runner`                      |

### Problem Authoring Scripts (`packages/problems/package.json`)

Run with `pnpm --filter @easyshell/problems run <script>`:

| Command                     | Description                                                                      |
| --------------------------- | -------------------------------------------------------------------------------- |
| `new`                       | Scaffold a new problem directory under `packages/problems/data/problems/`        |
| `build <slug...\|all>`      | Build local testcase Docker images (`--contexts-only` writes buildx contexts)    |
| `test <slug...\|all\|base>` | Validate configs/series/wiki (`base`) and run problem tests against built images |
| `changed`                   | List problems whose image inputs changed since a base commit or previous release |
| `cache:website`             | Generate the autogenerated problem bundle for `apps/website`                     |
| `cache:coordinator`         | Generate the autogenerated problem bundle for `apps/coordinator`                 |

See [`TESTING.md`](TESTING.md) for unit, SQLite integration, coverage gate, and E2E test conventions, and [`docs/releases.md#ci`](docs/releases.md#ci) for the full CI pipeline.

---

## Documentation

| Document                                                                     | Topic                                                                                                                                                        |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`TESTING.md`](TESTING.md)                                                   | Layered Vitest unit, SQLite integration, coverage gates, and Testcontainers E2E conventions                                                                  |
| [`docs/deployment.md`](docs/deployment.md)                                   | Production deployment, runner provisioning, sandbox hardening, token rotation, and troubleshooting                                                           |
| [`docs/releases.md`](docs/releases.md)                                       | `release-please` workflow, multi-arch image publishing, and incremental problem image rebuilds                                                               |
| [`docs/multi-runtime-runners.md`](docs/multi-runtime-runners.md)             | Multi-runtime routing (`alpine-shell`, `linux-container`, `linux-systemd`, `docker-dind`, `k8s-cluster`), PTY transport, and `live_verify` verifier contract |
| [`docs/protocol/coordinator-runner.md`](docs/protocol/coordinator-runner.md) | Coordinator/Runner tRPC schemas, PostgreSQL & SQLite tables, WebSocket PTY frames, and failure-handling matrix                                               |
| [`packages/problems/README.md`](packages/problems/README.md)                 | Problem authoring rules, testcase structure, and local Docker verification                                                                                   |
