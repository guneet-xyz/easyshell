# Problem Statement

Build a non-root container image **`localhost/custom-api:1.0`** offline from **`/root/app/Containerfile`** packaging the staged executable server **`/root/app/server.sh`** (port `8089`, `GET /health`), and run it as container **`custom-api`** on **`127.0.0.1:8089`**.

# Requirements

- Author **`/root/app/Containerfile`**:
  - `FROM alpine:3.21`
  - Copy `server.sh` into the image with executable permissions (`0755`)
  - `EXPOSE 8089`
  - `USER 1000` (non-root)
  - `CMD` or `ENTRYPOINT` executing `server.sh`
- Build **`localhost/custom-api:1.0`** offline with `User=1000` and exposed port `8089/tcp`.
- Run detached container **`custom-api`** from `localhost/custom-api:1.0` publishing **`127.0.0.1:8089:8089`**, executing as UID **`1000`**, and returning **`{"status":"ok","app":"custom-api"}`** on **`GET http://127.0.0.1:8089/health`**.

# Environment

- Airgapped VM with **`alpine:3.21`** pre-loaded in local Podman storage; use `--pull=never`.
