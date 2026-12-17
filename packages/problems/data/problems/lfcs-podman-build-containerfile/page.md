# Problem Statement

This airgapped VM has **Podman** pre-loaded with the `alpine:3.21` base image, and a zero-dependency HTTP health server script is staged at **`/root/app/server.sh`** (mode `0755`, listening on port `8089` and serving `GET /health`).

Author a non-root **`/root/app/Containerfile`**, build the image **`localhost/custom-api:1.0`** completely offline (`--pull=never`), and run it as container **`custom-api`** published on `127.0.0.1:8089`. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Author `/root/app/Containerfile`**:
   - Start from `FROM alpine:3.21`.
   - Copy `server.sh` into the image with executable permissions (`0755`).
   - Declare `EXPOSE 8089`.
   - Drop root privileges with `USER 1000`.
   - Set `CMD` (or `ENTRYPOINT`) to execute `server.sh`.
2. **Build `localhost/custom-api:1.0` offline**:
   - Run `podman build --pull=never -t localhost/custom-api:1.0 /root/app`.
3. **Run detached container `custom-api`**:
   - Launch `custom-api` from `localhost/custom-api:1.0` publishing `127.0.0.1:8089:8089`.
   - Verify it executes as UID `1000` and serves `{"status":"ok","app":"custom-api"}` on `http://127.0.0.1:8089/health`.

# Verification Checklist

Before evaluating, verify the image config, runtime UID, and health endpoint:

- `podman image inspect localhost/custom-api:1.0 --format '{{.Config.User}} {{.Config.ExposedPorts}}'`
- `podman exec custom-api id -u` (expects `1000`)
- `curl -fsS http://127.0.0.1:8089/health`
