#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/app-router
cat <<'EOF' > /etc/app-router/routes.conf
# App Router Routes (one <prefix>=<backend> per line)
/api/v1=10.10.0.10:8080
/healthz=127.0.0.1:9500
EOF
chmod 0644 /etc/app-router/routes.conf

cat <<'EOF' > /usr/local/bin/app-router
#!/usr/bin/env python3
import argparse
import json
import os
import signal
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def parse_routes(path: str) -> dict[str, str]:
    routes: dict[str, str] = {}
    with open(path, "r", encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip()
                if k and v:
                    routes[k] = v
    return routes


def main() -> None:
    parser = argparse.ArgumentParser(description="App Router Daemon")
    parser.add_argument("--port", type=int, default=9500)
    parser.add_argument("--config", type=str, default="/etc/app-router/routes.conf")
    args = parser.parse_args()

    # Atomic reference swap avoids acquiring locks inside signal handlers.
    state = {"routes": parse_routes(args.config), "reload_count": 0}

    def handle_sighup(_signum: int, _frame: object) -> None:
        nonlocal state
        try:
            new_routes = parse_routes(args.config)
            new_count = state["reload_count"] + 1
            state = {"routes": new_routes, "reload_count": new_count}
            print(
                f"app-router: reloaded {len(new_routes)} routes from {args.config} (reload_count={new_count})",
                flush=True,
            )
        except Exception as exc:
            print(f"app-router: failed to reload {args.config}: {exc}", file=sys.stderr, flush=True)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print("app-router: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGHUP, handle_sighup)
    signal.signal(signal.SIGTERM, handle_sigterm)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path in ("/routes", "/health"):
                snap = state
                payload = json.dumps(
                    {
                        "status": "ok",
                        "service": "app-router",
                        "reload_count": snap["reload_count"],
                        "routes": snap["routes"],
                        "pid": os.getpid(),
                    }
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, fmt: str, *msg_args: object) -> None:
            print(f"app-router: {fmt % msg_args}", flush=True)

    server = ReusableHTTPServer(("127.0.0.1", args.port), Handler)
    print(
        f"app-router: listening on 127.0.0.1:{args.port} with {len(state['routes'])} routes",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/app-router

cat <<'EOF' > /usr/local/bin/reload-router
#!/usr/bin/env bash
set -euo pipefail
systemctl reload app-router.service
echo "reload-router: reloaded app-router.service from /etc/app-router/routes.conf"
EOF
chmod 0755 /usr/local/bin/reload-router

mkdir -p /etc/systemd/system/multi-user.target.wants
cat <<'EOF' > /etc/systemd/system/app-router.service
[Unit]
Description=App Router HTTP Daemon
After=local-fs.target

[Service]
Type=simple
ExecStart=/usr/local/bin/app-router --port 9500 --config /etc/app-router/routes.conf
ExecReload=/bin/kill -HUP $MAINPID
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/app-router.service
ln -sf /etc/systemd/system/app-router.service /etc/systemd/system/multi-user.target.wants/app-router.service
