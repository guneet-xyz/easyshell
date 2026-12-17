#!/usr/bin/env bash
set -euo pipefail

cat <<'EOF' > /usr/local/bin/batch-indexer
#!/usr/bin/env python3
import argparse
import json
import os
import signal
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def read_no_new_privs() -> int:
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("NoNewPrivs:"):
                    return int(line.split(":", 1)[1].strip())
    except Exception:
        pass
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Batch Indexer Daemon")
    parser.add_argument("--port", type=int, default=9310)
    args = parser.parse_args()

    # Verify /tmp is writable (including under PrivateTmp=yes)
    marker = os.path.join("/tmp", f"batch-indexer-{os.getpid()}.tmp")
    with open(marker, "w", encoding="utf-8") as fh:
        fh.write("ready\n")

    nnp = read_no_new_privs()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path == "/health":
                payload = json.dumps(
                    {
                        "status": "ok",
                        "service": "batch-indexer",
                        "pid": os.getpid(),
                        "no_new_privs": nnp,
                        "tmp_marker": os.path.isfile(marker),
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
            print(f"batch-indexer: {fmt % msg_args}", flush=True)

    server = ReusableHTTPServer(("127.0.0.1", args.port), Handler)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print("batch-indexer: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_sigterm)
    print(
        f"batch-indexer: listening on 127.0.0.1:{args.port} (pid={os.getpid()}, NoNewPrivs={nnp})",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/batch-indexer

mkdir -p /etc/systemd/system/multi-user.target.wants
cat <<'EOF' > /etc/systemd/system/batch-indexer.service
[Unit]
Description=Unconfined Batch Indexer Service
After=local-fs.target

[Service]
Type=simple
ExecStart=/usr/local/bin/batch-indexer --port 9310
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/batch-indexer.service
ln -sf /etc/systemd/system/batch-indexer.service /etc/systemd/system/multi-user.target.wants/batch-indexer.service
