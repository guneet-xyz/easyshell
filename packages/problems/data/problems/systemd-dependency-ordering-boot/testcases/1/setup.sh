#!/usr/bin/env bash
set -euo pipefail

cat <<'EOF' > /usr/local/bin/kv-store
#!/usr/bin/env python3
import argparse
import json
import os
import signal
import socket
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def sd_notify(state: str) -> bool:
    addr = os.environ.get("NOTIFY_SOCKET")
    if not addr:
        return False
    if addr.startswith("@"):
        addr = "\0" + addr[1:]
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
        sock.connect(addr)
        sock.sendall(state.encode("utf-8"))
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Local Key-Value Store")
    parser.add_argument("--port", type=int, default=9401)
    args = parser.parse_args()

    print("kv-store: warming up storage index (1.2s)...", flush=True)
    time.sleep(1.2)

    payload = json.dumps(
        {
            "status": "ok",
            "service": "kv-store",
            "ready": True,
            "pid": os.getpid(),
        }
    ).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path == "/health":
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, fmt: str, *msg_args: object) -> None:
            print(f"kv-store: {fmt % msg_args}", flush=True)

    server = ReusableHTTPServer(("127.0.0.1", args.port), Handler)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print("kv-store: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_sigterm)
    notified = sd_notify(f"READY=1\nSTATUS=Listening on 127.0.0.1:{args.port}")
    print(
        f"kv-store: listening on 127.0.0.1:{args.port} (sd_notify={notified})",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/kv-store

cat <<'EOF' > /usr/local/bin/order-api
#!/usr/bin/env python3
import argparse
import json
import os
import signal
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KV_HEALTH_URL = "http://127.0.0.1:9401/health"


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def check_kv_store() -> bool:
    try:
        with urllib.request.urlopen(KV_HEALTH_URL, timeout=1.0) as resp:
            if resp.status != 200:
                return False
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("status") == "ok" and data.get("service") == "kv-store"
    except Exception:
        return False


def main() -> None:
    parser = argparse.ArgumentParser(description="Order API Service")
    parser.add_argument("--port", type=int, default=9402)
    args = parser.parse_args()

    if not check_kv_store():
        print(
            f"FATAL: order-api cannot reach kv-store at {KV_HEALTH_URL} during startup; exiting",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path == "/health":
                upstream_ok = check_kv_store()
                code = 200 if upstream_ok else 503
                body = json.dumps(
                    {
                        "status": "ok" if upstream_ok else "degraded",
                        "service": "order-api",
                        "upstream": "ok" if upstream_ok else "unreachable",
                        "pid": os.getpid(),
                    }
                ).encode("utf-8")
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, fmt: str, *msg_args: object) -> None:
            print(f"order-api: {fmt % msg_args}", flush=True)

    server = ReusableHTTPServer(("127.0.0.1", args.port), Handler)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print("order-api: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_sigterm)
    print(f"order-api: connected to kv-store and listening on 127.0.0.1:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/order-api

mkdir -p /etc/systemd/system/multi-user.target.wants

# Intentionally misconfigured: Type=simple ignores readiness notification
cat <<'EOF' > /etc/systemd/system/kv-store.service
[Unit]
Description=Local Key-Value Store
After=local-fs.target

[Service]
Type=simple
ExecStart=/usr/local/bin/kv-store --port 9401
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/kv-store.service

# Intentionally misconfigured: missing After=, Requires=, and PartOf=kv-store.service
cat <<'EOF' > /etc/systemd/system/order-api.service
[Unit]
Description=Order API Service
After=local-fs.target

[Service]
Type=simple
ExecStart=/usr/local/bin/order-api --port 9402
Restart=no

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/order-api.service

ln -sf /etc/systemd/system/kv-store.service /etc/systemd/system/multi-user.target.wants/kv-store.service
ln -sf /etc/systemd/system/order-api.service /etc/systemd/system/multi-user.target.wants/order-api.service
