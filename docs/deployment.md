# Deployment

This guide covers the current deployment paths for easyshell after the Coordinator/Runner cutover.

## What gets deployed

Releases publish every image to `cr.guneet.dev`; see [Releases](releases.md) for how they are built, tested and tagged.

| Artifact       | Image                                                                                                  | Source                               | Runtime role                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| website        | `cr.guneet.dev/easyshell/website:vX.Y.Z`                                                               | `apps/website/Dockerfile`            | Next.js frontend. Calls Coordinator for terminal sessions and submission grading.                         |
| migrator       | `cr.guneet.dev/easyshell/migrator:vX.Y.Z`                                                              | `apps/migrator/Dockerfile`           | Runs Drizzle migrations before application services start.                                                |
| coordinator    | `cr.guneet.dev/easyshell/coordinator:vX.Y.Z`                                                           | `apps/coordinator/Dockerfile`        | HTTP control plane. Owns queue polling, runner selection, retry procedures, and terminal-session routing. |
| runner         | `cr.guneet.dev/easyshell/runner:vX.Y.Z`                                                                | `apps/runner/Dockerfile`             | Executes jobs through Docker. Owns Docker socket access and embedded SQLite state.                        |
| problem images | `cr.guneet.dev/easyshell-problems/{problemSlug}-{testcaseId}:latest` (plus optional `-sidecar:latest`) | `packages/problems/scripts/build.ts` | Testcase containers and optional isolated sidecar containers, pulled by the runner at run time.           |

Application images are multi-architecture (`linux/amd64`, `linux/arm64`) and tagged `vX.Y.Z`, `vX.Y`, `vX` (from 1.0) and `latest`. Deploy all four at the same version, pinned as `vX.Y.Z@sha256:…`. Only the latest 2 versions stay available; see [Releases](releases.md#application-images). Problem images only have `latest`, which a release moves when the problem changes.

The local Compose stack in `compose.yml` starts `migrator`, `coordinator`, and `website` by default. `runner` and `runner-2` sit behind the `runners` Compose profile and are started explicitly (either directly with `docker compose --profile runners up -d runner runner-2`, or via `pnpm run docker:up:full`, which also seeds the two dev runner rows so their fixed tokens work). `session-manager` and `submission-manager` are legacy-profile placeholders only.

## Required infrastructure

- PostgreSQL reachable by `migrator`, `coordinator`, and `website`.
- Docker host(s) for runners with `/var/run/docker.sock` mounted into each runner container.
- External Docker network named `easyshell` for Compose deployments.
- Pull access to the `easyshell` and `easyshell-problems` projects on `cr.guneet.dev` (both are public).

Publishing needs the GitHub `release` environment described in [Releases](releases.md#one-time-setup).

## Runtime environment

### Coordinator

| Variable                     | Required         | Notes                                                                                                                                                                                                    |
| ---------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | yes              | PostgreSQL connection string.                                                                                                                                                                            |
| `WEBSITE_TOKEN`              | yes              | Bearer token used by the website. Must match website `WEBSITE_TOKEN`.                                                                                                                                    |
| `COORDINATOR_PORT`           | no               | Defaults to `4100`.                                                                                                                                                                                      |
| `COORDINATOR_DRAIN_DELAY_MS` | no               | Pre-close `/healthz` drain grace window (ms) on `SIGTERM`/`SIGINT` before `server.close()`, giving upstream proxies time to stop routing to the shutting-down replica. Defaults to `2000` (max `60000`). |
| `MAX_ATTEMPTS`               | no               | Defaults to `3`.                                                                                                                                                                                         |
| `MAX_IN_FLIGHT_DISPATCHES`   | no               | Maximum concurrent in-flight queue-poller dispatches. Defaults to `16`.                                                                                                                                  |
| `STARTUP_PROBE_TIMEOUT_MS`   | no               | Bounded startup probe window (ms) for PostgreSQL reachability retries before failing fast. Defaults to `15000` (15s).                                                                                    |
| `SKIP_STARTUP_PROBES`        | no               | Set to `true`/`1` to skip startup dependency probes (defaults to `false`; keep disabled in production).                                                                                                  |
| `LOG_LEVEL`                  | no               | One of `trace`, `debug`, `info`, `warn`, `error`, `fatal`.                                                                                                                                               |
| `NODE_ENV`                   | no               | Use `production` for deployed services.                                                                                                                                                                  |
| `COORDINATOR_SECRET_KEY`     | yes (production) | 64 hex chars (32 bytes, e.g. `openssl rand -hex 32`). Required when `NODE_ENV=production`; enables AES-256-GCM storage for runner secrets and refuses plaintext envelopes. Optional in dev/test.         |

### Runner

| Variable                                     | Required | Notes                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RUNNER_ID`                                  | yes      | Server-issued runner id. Copy from the admin UI at `/admin/runners` after clicking **Create runner**.                                                                                                                                                                                                                                                                       |
| `RUNNER_TOKEN`                               | yes      | Server-issued bearer token, shown ONCE in the admin UI. Rotate via **Rotate token**; store as a secret.                                                                                                                                                                                                                                                                     |
| `RUNNER_NAME`                                | yes      | Human-readable runner name.                                                                                                                                                                                                                                                                                                                                                 |
| `RUNNER_PUBLIC_URL`                          | yes      | URL the coordinator uses to call the runner.                                                                                                                                                                                                                                                                                                                                |
| `COORDINATOR_URL`                            | yes      | Coordinator HTTP URL.                                                                                                                                                                                                                                                                                                                                                       |
| `RUNNER_HOST`                                | no       | Optional bind address for the runner HTTP/WebSocket server (e.g. a Tailscale IP like `100.106.99.23`). When unset or blank, binds to the wildcard interface.                                                                                                                                                                                                                |
| `RUNNER_PORT`                                | no       | Listen port. Defaults to `4200`.                                                                                                                                                                                                                                                                                                                                            |
| `RUNNER_DB_PATH`                             | no       | Defaults to `/var/lib/easyshell-runner/runner.db`. Persist this path with a volume.                                                                                                                                                                                                                                                                                         |
| `WORKING_DIR`                                | no       | Defaults to `/tmp/easyshell`. Mount this if you need host-visible work directories.                                                                                                                                                                                                                                                                                         |
| `SUBMISSION_MAX_CONCURRENCY`                 | no       | Defaults to `4`.                                                                                                                                                                                                                                                                                                                                                            |
| `SESSION_MAX_CONCURRENCY`                    | no       | Defaults to `64`.                                                                                                                                                                                                                                                                                                                                                           |
| `RUNNER_RUNTIME_SESSION_CAPS`                | no       | Optional JSON object mapping runtime names to positive-integer session caps (e.g. `'{"k8s-cluster": 6}'`, default `{}`). Enforced alongside `SESSION_MAX_CONCURRENCY` so heavy runtimes cannot starve lighter runtimes.                                                                                                                                                     |
| `RUNNER_RUNTIME_SUBMISSION_CAPS`             | no       | Optional JSON object mapping runtime names to positive-integer submission caps (e.g. `'{"k8s-cluster": 2}'`, default `{}`). Enforced alongside `SUBMISSION_MAX_CONCURRENCY`.                                                                                                                                                                                                |
| `FIRECRACKER_SNAPSHOT_ENABLED`               | no       | Enable opt-in Firecracker full VM snapshot caching (`PUT /snapshot/create`) and fast `MAP_PRIVATE` restore (`PUT /snapshot/load`) with automatic fallback to cold boot on error (`true`/`false`, default `false`).                                                                                                                                                          |
| `FIRECRACKER_SNAPSHOT_RUNTIMES`              | no       | Comma-separated Firecracker runtimes eligible for warm snapshots (`k8s-cluster` and/or `linux-systemd`, default `k8s-cluster`). Problems with dynamic `extra_disks` bypass snapshots cleanly.                                                                                                                                                                               |
| `FIRECRACKER_SNAPSHOT_MAX_ENTRIES`           | no       | Maximum number of cached snapshot directories retained on disk before oldest-used (LRU) snapshots are evicted (positive integer, default `12`). Size it to the pool: a 768 MiB `k8s-cluster` entry allocates about 1.6 GiB (`snapshot.mem` plus `rootfs.ext4`, part of which is shared with the base image by reflink), and base images in the same pool are never evicted. |
| `FIRECRACKER_SNAPSHOT_MAX_CONCURRENT_BUILDS` | no       | Maximum number of snapshot builder VMs running at once across all images (`1`-`16`, default `1`). Each build reserves `2 * memory + 128 MiB` of host RAM until it ends; further builds queue for up to 5 minutes. Requests for the same image share one build.                                                                                                              |
| `FIRECRACKER_SNAPSHOT_DIR`                   | no       | Optional directory override for cached Firecracker snapshots (defaults to `<FIRECRACKER_POOL_DIR>/snapshots`). Keep on the same XFS/reflink filesystem as `FIRECRACKER_CHROOT_BASE_DIR` for instant hardlinking.                                                                                                                                                            |
| `SESSION_IDLE_TIMEOUT_MS`                    | no       | Idle inactivity timeout for terminal sessions in milliseconds. Defaults to `900000` (15 minutes).                                                                                                                                                                                                                                                                           |
| `RUNNER_SHUTDOWN_DRAIN_MS`                   | no       | Maximum time (ms) on `SIGTERM`/`SIGINT` to wait for in-flight grading submissions (`submission_used === 0`) after calling `runners.drain` and flipping `/healthz` to `503`. Defaults to `20000` (max `300000`).                                                                                                                                                             |
| `RUNNER_LABELS`                              | no       | Optional JSON object of labels reported on heartbeat (defaults to `{}`; empty objects never overwrite admin-set labels).                                                                                                                                                                                                                                                    |
| `RUNNER_RUNTIME_LABELS`                      | no       | Optional comma-separated list of runtimes advertised as `labels.runtime` (e.g. `linux-systemd` or `alpine-shell,linux-systemd`).                                                                                                                                                                                                                                            |
| `RUNNER_MAX_MEMORY_MB`                       | no       | Hard upper ceiling for per-container memory in MiB. Defaults to `256`. Incoming requests above this value are clamped.                                                                                                                                                                                                                                                      |
| `RUNNER_MIN_FREE_MEM_MB`                     | no       | Host RAM safety floor in MiB subtracted from `/proc/meminfo` `MemAvailable` before admitting workloads or advertising schedulable free RAM (non-negative integer, default `512`; e.g. `6144` on zero-swap KVM hosts).                                                                                                                                                       |
| `RUNNER_MEM_WARMUP_TTL_MS`                   | no       | Short TTL in ms for runner-side warmup memory reservations held while newly admitted containers/microVMs fault in pages (positive integer, default `15000`). Firecracker VM starts and snapshot builds hold theirs until they finish, whatever this value.                                                                                                                  |
| `RUNNER_MAX_CPUS`                            | no       | Hard upper ceiling for per-container CPU quota. Defaults to `0.5`. Incoming requests above this value are clamped.                                                                                                                                                                                                                                                          |
| `RUNNER_MAX_SUBMISSION_TIMEOUT_MS`           | no       | Hard upper ceiling for submission execution timeout in ms. Defaults to `120000` (120s).                                                                                                                                                                                                                                                                                     |
| `RUNNER_MAX_EXEC_TIMEOUT_MS`                 | no       | Hard upper ceiling for terminal session `exec` timeout in ms. Defaults to `30000` (30s).                                                                                                                                                                                                                                                                                    |
| `RUNNER_ALLOW_BRIDGE_NETWORK`                | no       | Whether containers may request `network_mode: "bridge"` (`true`/`false`, default `false`). When `false`, bridge requests are rejected with `BAD_REQUEST`.                                                                                                                                                                                                                   |
| `DOCKER_REGISTRY`                            | optional | Prefix used when pulling testcase images.                                                                                                                                                                                                                                                                                                                                   |
| `STARTUP_PROBE_TIMEOUT_MS`                   | no       | Bounded startup probe window (ms) for Docker daemon (`docker version`) and Coordinator (`/health.ping`) retries before failing fast. Defaults to `15000`.                                                                                                                                                                                                                   |
| `SKIP_STARTUP_PROBES`                        | no       | Set to `true`/`1` to skip startup probes (defaults to `false`; only for isolated single-container smoke tests without Docker/Coordinator).                                                                                                                                                                                                                                  |
| `LOG_LEVEL`                                  | no       | Use `info` or `warn` in production.                                                                                                                                                                                                                                                                                                                                         |
| `NODE_ENV`                                   | no       | Use `production` for deployed services.                                                                                                                                                                                                                                                                                                                                     |

### Runner sandbox

By default, the runner starts user containers with `--network none`, `--pids-limit 256`, `64 MiB` memory, and `0.1` CPU, validates container and image names, and removes session containers after an hour. Problems may specify higher per-problem `resource_limits` (`memory_mb`, `cpus`, `network_mode`, `timeout_ms`) in their config; the runner clamps numeric limits into `[min, RUNNER_MAX_*]` and rejects `network_mode: "bridge"` unless `RUNNER_ALLOW_BRIDGE_NETWORK=true`. Submissions default to 30 seconds to run (a timeout is a failed testcase); the testcase image is pulled beforehand with its own 120s limit. Point `DOCKER_HOST` at a dedicated Docker engine for user code, ideally with `--userns-remap` so container root is an unprivileged host user; the runner prepares its work directories for that. Size the engine's memory for `(SESSION_MAX_CONCURRENCY + SUBMISSION_MAX_CONCURRENCY) × RUNNER_MAX_MEMORY_MB`, or lower the concurrency to fit, so a full runner cannot exhaust it. See [Multi-runtime runners](multi-runtime-runners.md) for attaching dedicated `linux-systemd`, `docker-dind`, and `k8s-cluster` runner pools.

#### DinD address-pool requirement for isolated `--internal` sidecar networks

Problems with an isolated sidecar create one per-session or per-job `--driver bridge --internal` Docker network (`easyshell-net-*`). Docker's default bridge address pool only allocates ~31 subnets, which will be exhausted under normal concurrent session/submission load (`could not find an available, non-overlapping IPv4 address pool`).

Configure the sandbox Docker daemon / DinD service (`easyshell-dind`) with a `/29` address pool before running sidecar-enabled problems in production:

```sh
dockerd --default-address-pool base=10.200.0.0/16,size=29
```

A `10.200.0.0/16` pool sliced into `/29` subnets provides **8,192 concurrent isolated internal networks** (each supporting up to 6 container IPs — plenty for a learner container plus one or more sidecars). Ensure `WORKING_DIR` (including its `sidecars/` subdirectory) is shared between the runner and the sandbox Docker daemon when running with DinD.

### Website

| Variable                                      | Required | Notes                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                | yes      | PostgreSQL connection string.                                                                                                                                                                                                                                                                                                                                          |
| `BETTER_AUTH_SECRET`                          | yes      | At least 32 characters; signs better-auth sessions.                                                                                                                                                                                                                                                                                                                    |
| `BETTER_AUTH_URL`                             | yes      | Public website URL, used for auth callbacks and sign-in links.                                                                                                                                                                                                                                                                                                         |
| `COORDINATOR_URL`                             | yes      | URL reachable from the website container to the coordinator.                                                                                                                                                                                                                                                                                                           |
| `WEBSITE_TOKEN`                               | yes      | Bearer token used to authenticate website→coordinator calls. Must match coordinator `WEBSITE_TOKEN`.                                                                                                                                                                                                                                                                   |
| `ADMIN_EMAILS`                                | yes      | Comma-separated list of user emails granted access to `/admin/*` routes (including runner CRUD).                                                                                                                                                                                                                                                                       |
| `EMAIL_FROM`                                  | no       | Sender for email sign-in links, e.g. `easyshell <auth@example.com>`. Email sign-in is enabled only when set.                                                                                                                                                                                                                                                           |
| `AWS_REGION`                                  | no       | Amazon SES region. Defaults to `us-east-1`.                                                                                                                                                                                                                                                                                                                            |
| `SES_CONFIGURATION_SET`                       | no       | SES configuration set for sign-in emails.                                                                                                                                                                                                                                                                                                                              |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | with SES | Credentials allowed to `ses:SendEmail` as `EMAIL_FROM` (any standard AWS credential source works).                                                                                                                                                                                                                                                                     |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | no       | OAuth sign-in; each provider is offered only when both of its values are set.                                                                                                                                                                                                                                                                                          |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`   | no       | As above.                                                                                                                                                                                                                                                                                                                                                              |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`   | no       | As above.                                                                                                                                                                                                                                                                                                                                                              |
| `POSTHOG_HOST`                                | no       | Server-side PostHog host. Without it the `/ph` proxy is disabled.                                                                                                                                                                                                                                                                                                      |
| `NEXT_PUBLIC_POSTHOG_KEY`                     | no       | Public PostHog key, compiled in at build time. Without it analytics are off.                                                                                                                                                                                                                                                                                           |
| `TRUSTED_PROXIES`                             | no       | Comma-separated reverse-proxy IPs/CIDRs (e.g. `127.0.0.1,10.0.0.0/8`) trusted for `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` IP resolution. **Set this in production behind a reverse proxy or Cloudflare**; when unset, forwarded headers are ignored and IP-based auth/guest/telemetry rate limits fail closed into a conservative shared fallback bucket. |
| `STARTUP_PROBE_TIMEOUT_MS`                    | no       | Bounded startup probe window (ms) in the standalone server (`server.mjs`) for PostgreSQL (`SELECT 1`) and Coordinator (`/health.ping`) retries before failing fast. Defaults to `15000`.                                                                                                                                                                               |
| `SKIP_STARTUP_PROBES`                         | no       | Set to `true`/`1` to skip standalone startup probes (defaults to `false`; only for isolated single-container smoke tests without a live Coordinator).                                                                                                                                                                                                                  |
| `WEBSITE_DRAIN_DELAY_MS`                      | no       | Pre-close `/healthz` drain grace window (ms) in `standalone.ts` on `SIGTERM`/`SIGINT` before closing WebSockets and HTTP sockets, allowing upstream proxies (e.g. Caddy 1s health checks) to rotate traffic away cleanly. Defaults to `2000` when `NODE_ENV=production` (`0` otherwise; max `60000`).                                                                  |

Configure at least one sign-in method (email or an OAuth provider). OAuth callback URLs are `${BETTER_AUTH_URL}/api/auth/callback/<provider>` (`google`, `github`, `discord`). Account linking matches verified emails across providers (`allowDifferentEmails: false`); unverified provider emails are never auto-linked to existing accounts.

### Startup fail-fast probes

All three long-running services verify their required dependencies before serving traffic, using a bounded retry window (`STARTUP_PROBE_TIMEOUT_MS`, default `15000` ms, retrying every `500` ms) to absorb brief concurrent-boot races without spurious crash-loops, and exiting non-zero with a redacted fatal log if a dependency remains unreachable or misconfigured:

- **Coordinator:** probes PostgreSQL (`SELECT 1`) and verifies required schema migrations and `SELECT` grants on `easyshell_runner` (permanent PostgreSQL auth/catalog errors fail immediately without waiting for the retry window).
- **Runner:** probes Docker daemon reachability (`docker version`, honoring `DOCKER_HOST`) and Coordinator health (`GET ${COORDINATOR_URL}/health.ping?input=%7B%7D`) in parallel before running recovery or accepting traffic.
- **Website (standalone `server.mjs`):** probes PostgreSQL (`SELECT 1`) and Coordinator health (`GET ${COORDINATOR_URL}/health.ping?input=%7B%7D`) in parallel before spawning Next.js or binding port `3000`.

Set `SKIP_STARTUP_PROBES=true` only for isolated single-container image smoke tests where peer services are intentionally absent (never in production).

## Coordinator and Runner rollout

Runners are provisioned by an admin via the website's `/admin/runners` UI (backed by the coordinator's `admin.runners.*` tRPC procedures). There is no runner self-registration. Do migrations first, boot the control plane, then create+start each runner.

1. Apply database migrations before starting application services.

   ```sh
   DATABASE_URL=postgres://... pnpm exec drizzle-kit migrate
   ```

   The Compose stack does this through the `migrator` service.

2. Boot the coordinator and the website with their production environment. The coordinator needs `WEBSITE_TOKEN` and `COORDINATOR_SECRET_KEY` (64 hex chars; generate with `openssl rand -hex 32`); the website needs the matching `WEBSITE_TOKEN` plus `ADMIN_EMAILS`. If upgrading an older deployment that previously ran without `COORDINATOR_SECRET_KEY`, check for legacy plaintext rows (`SELECT id, name FROM easyshell_runner WHERE secret_nonce = 'plaintext';`) and rotate each runner's token via `/admin/runners` before/during rollout because production refuses to decrypt plaintext envelopes.

   ```sh
   docker run --rm -d \
     --name coordinator \
     -e DATABASE_URL=postgres://... \
     -e WEBSITE_TOKEN=... \
     -e COORDINATOR_SECRET_KEY=... \
     -e NODE_ENV=production \
     -p 4100:4100 \
     coordinator-image

   docker run --rm -d \
     --name website \
     -e DATABASE_URL=postgres://... \
     -e COORDINATOR_URL=http://coordinator:4100 \
     -e WEBSITE_TOKEN=... \
     -e ADMIN_EMAILS="admin@example.com,ops@example.com" \
     -e BETTER_AUTH_SECRET=... \
     -e BETTER_AUTH_URL=https://easyshell.example.com \
     -e EMAIL_FROM="easyshell <auth@example.com>" \
     -e NODE_ENV=production \
     -p 3000:3000 \
     website-image
   ```

3. Log in to the website as one of the `ADMIN_EMAILS` users, open `/admin/runners`, and click **Create runner**. Enter the runner's `name` and `public_url`, then submit. The UI shows the newly issued `runner_id` and `runner_token` **exactly once** — copy both immediately.

4. Persist `RUNNER_ID` and `RUNNER_TOKEN` in the runner's deployment secrets.

5. Start the runner container with those secrets.

   ```sh
   docker run --rm -d \
     --name runner-1 \
     -e RUNNER_ID=... \
     -e RUNNER_TOKEN=... \
     -e RUNNER_NAME=runner-1 \
     -e RUNNER_PUBLIC_URL=http://runner-1:4200 \
     -e COORDINATOR_URL=http://coordinator:4100 \
     -e RUNNER_DB_PATH=/var/lib/easyshell-runner/runner.db \
     -e NODE_ENV=production \
     -v /var/run/docker.sock:/var/run/docker.sock \
     -v runner-data:/var/lib/easyshell-runner \
     -p 4200:4200 \
     runner-image
   ```

6. Confirm the runner heartbeats appear in the database.

   ```sql
   SELECT id, name, status, last_seen_at
   FROM easyshell_runner
   ORDER BY last_seen_at DESC;
   ```

For local development, the whole flow above collapses to a single command:

```sh
pnpm run docker:up:full
```

That script boots `migrator` + `coordinator` + `website`, runs `scripts/dev-seed-runner.ts` to insert two pre-provisioned dev runners (`dev-runner-1` and `dev-runner-2` with fixed tokens matching `compose.yml`), then starts the runners under the `runners` Compose profile.

### Post-revoke rotation lifecycle

When an admin clicks **Revoke** or **Rotate token** in `/admin/runners`, the affected runner's next authenticated request to the coordinator receives HTTP `401 Unauthorized`. On that response the runner enters a shared auth-blocked state:

1. **Auth-blocked flag flips on.** The runner stops accepting new dispatches, drains in-flight work, and skips all outbound calls that require a bearer token (heartbeat, `jobs.reportResult`, `jobs.reportProgress`, capacity reports).
2. **Backoff-only probing.** A single background probe re-tries `runners.heartbeat` with exponential backoff (jittered; capped at 5 minutes between attempts, never gives up). No other tokens or credentials are ever guessed — the runner only re-tries with the value currently in `RUNNER_TOKEN`.
3. **Cutover on success.** As soon as a probe succeeds, the auth-blocked flag clears atomically, queued push-retry work resumes, and the runner resumes accepting dispatches on its next heartbeat ack.
4. **Operator action:** for a revoked runner, delete the container or update `RUNNER_TOKEN` to a freshly rotated value. For a rotated runner, redeploy with the new `RUNNER_TOKEN` value from the admin UI; the probe will accept it on its next attempt.

The runner never logs the bearer value. Auth-blocked and cutover transitions are emitted as structured `warn` / `info` logs with the runner id and a monotonically increasing attempt counter so on-call can observe recovery without inspecting secrets.

### Token rotation

**Rotate token** on `/admin/runners` performs an R1 instant-cutover rotation. Semantics:

- **Single active token.** At any point in time exactly one bearer token is valid for a given `RUNNER_ID`. Rotating replaces the coordinator-side `secret_hash` + `secret_ciphertext` + `secret_nonce` atomically inside one Postgres transaction; the previous token stops working the instant the transaction commits. There is no dual-key overlap window.
- **UI shows new token once.** The admin UI displays the fresh `runner_token` a single time, then never again. Copy it before dismissing the dialog.
- **Runner reaction is the same as revoke.** The old-token runner enters the [post-revoke rotation lifecycle](#post-revoke-rotation-lifecycle) above. It stays auth-blocked until its `RUNNER_TOKEN` env var is updated to the new value AND the runner picks that value up (redeploy, restart, or secret-manager rollout).
- **No dispatch loss inside the runner.** Because the runner drains in-flight work when it goes auth-blocked and buffers unpushed results in local SQLite (`accepted_job.push_acked = 0`), rotating during an active job does not lose the result — it will be pushed on the first successful heartbeat after cutover.
- **Coordinator-side dispatch skip.** While the runner is auth-blocked, the coordinator's `runner-picker` skips it (revoked runners are filtered by the `WHERE revoked_at IS NULL` guard). Once the new token is in place and heartbeat resumes, the picker considers it again.

#### Concurrent rotation (two admins)

If two admins rotate the same runner simultaneously, the dashboard may show a `409 CONFLICT` error. The exact guidance shown in the UI is:

Another admin rotated this runner's token while you were preparing this rotation (409 CONFLICT). Refresh the page and coordinate with the other admin before retrying: (1) if they already copied the winning token and deployed the runner, DO NOT retry — the runner is already reachable and retrying would invalidate the working token; (2) if the winning token was not captured (browser refreshed / walked away) or should be invalidated for policy reasons, rotate again to generate a fresh token. The other admin's plaintext token cannot be recovered from the dashboard — it was view-once.

For scheduled key hygiene (compliance rotations), run rotate during a maintenance window and coordinate the runner-side `RUNNER_TOKEN` update within the same window; anything that dispatched to that runner before cutover is safe (buffered locally), anything that would dispatch during the gap is routed to a different active runner or waits in queue.

## Compose rollout

For a single-host rollout matching the local topology, use the convenience script:

```sh
docker network create easyshell || true
pnpm run docker:build
pnpm run docker:up:full
```

`pnpm run docker:up:full` runs the migrator, boots `coordinator` + `website`, seeds the two dev runner rows (`dev-runner-1` and `dev-runner-2` with the fixed `dev-runner-token-{1,2}` tokens hard-coded in `compose.yml`), then starts the runner containers under the `runners` profile.

If you need to run the steps manually (for a production single-host rollout with real credentials):

```sh
docker network create easyshell || true
docker compose build migrator coordinator runner runner-2 website
docker compose run --rm migrator
docker compose up -d coordinator website
# provision each runner via /admin/runners in the website, then:
docker compose --profile runners up -d runner runner-2
```

Required `.env` values are the variables listed above. The default `compose.yml` uses development tokens for local use; production deployments must override those values through secrets or environment-specific Compose files, and each runner's `RUNNER_ID` / `RUNNER_TOKEN` pair must be issued out of band via the admin UI.

Check service health:

```sh
curl -fsS http://localhost:4100/healthz
curl -fsS http://localhost:4200/healthz
curl -fsS http://localhost:3000/healthz
```

### Zero-downtime rolling updates

All three long-running services expose an unauthenticated `GET`/`HEAD /healthz` endpoint returning `200 {"ok":true}` while ready and `503 {"ok":false,"status":"draining"}` immediately upon `SIGTERM`/`SIGINT`:

- **Coordinator (`:4100`):** Immediately flips `/healthz` to `503`, stops the watchdog, and aborts the queue poller so no new jobs are claimed, then keeps HTTP open for `COORDINATOR_DRAIN_DELAY_MS` (default `2000` ms) so reverse proxies (e.g. Caddy `health_uri /healthz`, `health_interval 1s`) take the replica out of rotation before closing PTY WebSockets (`1001`), draining in-flight HTTP, and closing PostgreSQL.
- **Website (`:3000`):** Immediately flips `/healthz` to `503`, waits `WEBSITE_DRAIN_DELAY_MS` (default `2000` ms in production) while serving late-routed HTTP requests, then closes WebSockets (`1001`), drains in-flight HTTP, closes metrics/DB pools, and stops Next.js cleanly. While two website versions overlap, each has only its own scripts and styles, so a request for a missing `/_next/static/` file gets a `307` to the same file with `?retry=<n>` (up to 10 times). This relies on the proxy picking a replica for each request.
- **Runner (`:4200`):** Immediately flips `/healthz` to `503`, rejects any new session/submission reservations, stops periodic heartbeats, best-effort calls Coordinator `runners.drain` (2s bounded timeout), waits up to `RUNNER_SHUTDOWN_DRAIN_MS` (default `20000` ms) for in-flight grading submissions to finish, closes PTY WebSockets (`1001`) and HTTP cleanly, and stops reconciliation/push-retry timers. When the replacement runner boots and binds `:4200`, its initial boot heartbeat sends `status: "active"` to immediately transition `draining -> active`.

## Website rollout

1. Pick a release whose Release workflow run succeeded, and the website image's digest from its run summary.

2. Deploy `cr.guneet.dev/easyshell/website:vX.Y.Z@sha256:…` with runtime environment variables, including `COORDINATOR_URL`, `WEBSITE_TOKEN`, and `ADMIN_EMAILS`. Deploy the coordinator, runner and migrator at the same version.

3. Verify the site responds and can reach the coordinator.

   ```sh
   curl -fsS https://easyshell.sh
   ```

## Problem image rollout

Problem images are published by releases only: a release rebuilds, tests and moves `latest` for the problems whose inputs changed (see [Releases](releases.md#problem-images)). Runners pull them at run time, so new sessions and submissions use the new images as soon as the release finishes.

To build and test problem images locally, without publishing:

```sh
pnpm --filter @easyshell/problems run build list-files
pnpm --filter @easyshell/problems run test list-files
```

Runners pull testcase images by name. If `DOCKER_REGISTRY` is set on the runner (`cr.guneet.dev` for published images), it prefixes image names as:

```text
${DOCKER_REGISTRY}/easyshell-problems/{problemSlug}-{testcaseId}
```

The website, coordinator and runner must agree on this layout, so deploy them together when it changes.

## Post-deploy verification

Run these after any deployment:

```sh
pnpm test
pnpm test:e2e
scripts/smoke-coordinator-runner.sh
scripts/multi-runner-check.sh
```

For production smoke tests, set `DATABASE_URL`, `COORDINATOR_URL`, and `WEBSITE_TOKEN` to production-safe values. Do not run synthetic submissions against production unless the selected account/problem data is safe for smoke traffic.

## Rollback

Website rollback is an image rollback:

1. Re-point the deployment to the previous release's `website` image (`vX.Y.Z@sha256:…`). If it is no longer on `cr.guneet.dev`, [build it from its Git tag](releases.md#application-images).
2. Restart the website service.
3. Verify `COORDINATOR_URL` and `WEBSITE_TOKEN` still match the running coordinator.

Problem image rollback is a new release: revert the problem change on `main` and release it, which rebuilds that problem's images and moves their `latest` tags. There is no manual push.

Coordinator/Runner rollback depends on schema compatibility. The coordinator-runner migration adds queue and runner tables used by the new runtime; do not roll back to legacy `session-manager` or `submission-manager` services unless you have also restored their source and deployment definitions. The Compose legacy-profile services are placeholders for rollback drills, not full production services.

## Troubleshooting

### Publishing fails in GitHub Actions

Check the `release` environment's `DOCKER_USERNAME` and `DOCKER_PASSWORD` secrets and the key's pull + push grants on the `easyshell` and `easyshell-problems` projects, then use **Re-run failed jobs** on the release run. See [Releases](releases.md#when-publishing-fails).

### Runner exits after boot

The runner no longer self-registers, so the old `BOOTSTRAP-ME` message is gone. If a runner crash-loops immediately after boot, check its logs for one of these:

- `RUNNER_ID is required` or `RUNNER_TOKEN is required` — the env vars were not set. Create the runner in `/admin/runners` (or run `pnpm run dev:seed-runners` locally), copy the id + token, and set both.
- `401 Unauthorized` from the coordinator — the `RUNNER_TOKEN` value does not match the coordinator's stored hash for this `RUNNER_ID`. Either the runner was revoked, rotated, or the token was pasted wrong. See [Post-revoke rotation lifecycle](#post-revoke-rotation-lifecycle) for the recovery path.
- `runner not found` — the `RUNNER_ID` does not exist in `easyshell_runner` at all. Create it via `/admin/runners`.

### Runner cannot start containers

Confirm:

- `/var/run/docker.sock` is mounted.
- the runner container has Docker CLI installed.
- the `easyshell` Docker network exists if testcase containers need that network.
- `DOCKER_REGISTRY` points at the registry where problem images were pushed.

### Website cannot grade or open terminals

Confirm:

- website `COORDINATOR_URL` reaches the coordinator from inside the website runtime.
- website `WEBSITE_TOKEN` matches coordinator `WEBSITE_TOKEN`.
- at least one runner is `active` with positive submission/session capacity.
