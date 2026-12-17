#!/usr/bin/env bash
set -euo pipefail

if ! id -u metrics >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin metrics
fi

mkdir -p /var/lib/metrics-collector
cat <<'EOF' > /var/lib/metrics-collector/config.json
{"service":"metrics-collector","version":"1.4.2","env":"prod"}
EOF
chown -R metrics:metrics /var/lib/metrics-collector
chmod 0750 /var/lib/metrics-collector
chmod 0640 /var/lib/metrics-collector/config.json

cat <<'EOF' > /usr/local/bin/metrics-collector
#!/usr/bin/env python3
import argparse
import json
import os
import pwd
import signal
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def main() -> None:
    parser = argparse.ArgumentParser(description="Internal Metrics Collector")
    parser.add_argument("--port", type=int, default=9108)
    args = parser.parse_args()

    current_user = pwd.getpwuid(os.getuid()).pw_name
    if current_user != "metrics":
        print(
            f"FATAL: metrics-collector must run as user 'metrics', got '{current_user}'",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    cfg_path = os.path.join(os.getcwd(), "config.json")
    if not os.path.isfile(cfg_path):
        print(
            f"FATAL: config.json not found in WorkingDirectory '{os.getcwd()}'",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    with open(cfg_path, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)

    payload = json.dumps(
        {
            "status": "ok",
            "service": cfg.get("service", "metrics-collector"),
            "version": cfg.get("version", "unknown"),
            "user": current_user,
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
            print(f"metrics-collector: {fmt % msg_args}", flush=True)

    server = ReusableHTTPServer(("127.0.0.1", args.port), Handler)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print("metrics-collector: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_sigterm)
    print(
        f"metrics-collector: listening on 127.0.0.1:{args.port} as {current_user} in {os.getcwd()}",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/metrics-collector

# Intentionally broken and disabled unit file:
#   - Wrong User= (metricz)
#   - Missing WorkingDirectory=/var/lib/metrics-collector
#   - Wrong ExecStart= path (/usr/local/sbin instead of /usr/local/bin)
#   - Restart=no instead of Restart=on-failure
#   - Disabled (not symlinked in multi-user.target.wants)
cat <<'EOF' > /etc/systemd/system/metrics-collector.service
[Unit]
Description=Internal Metrics Collector Daemon
After=local-fs.target

[Service]
Type=simple
User=metricz
ExecStart=/usr/local/sbin/metrics-collector --port 9108
Restart=no

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/metrics-collector.service
