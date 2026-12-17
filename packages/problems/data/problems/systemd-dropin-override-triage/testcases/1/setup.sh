#!/usr/bin/env bash
set -euo pipefail

cat <<'EOF' > /usr/local/bin/api-worker
#!/usr/bin/env python3
import argparse
import json
import os
import resource
import signal
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MIN_NOFILE = 4096
MIN_MEMORY_BYTES = 128 * 1024 * 1024
RUN_DIR = "/run/api-worker"
PID_FILE = os.path.join(RUN_DIR, "worker.pid")


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def read_cgroup_memory_max() -> tuple[bool, int | None]:
    """Returns (is_unlimited, bytes_limit_or_none) from cgroup v2 memory.max."""
    try:
        with open("/proc/self/cgroup", "r", encoding="utf-8") as fh:
            for line in fh:
                parts = line.strip().split(":", 2)
                if len(parts) == 3 and parts[0] == "0":
                    cg_rel = parts[2].lstrip("/")
                    mem_max_path = os.path.join("/sys/fs/cgroup", cg_rel, "memory.max")
                    if os.path.isfile(mem_max_path):
                        raw = open(mem_max_path, "r", encoding="utf-8").read().strip()
                        if raw == "max":
                            return (True, None)
                        return (False, int(raw))
    except Exception:
        pass
    return (True, None)


def main() -> None:
    parser = argparse.ArgumentParser(description="Vendor API Worker")
    parser.add_argument("--port", type=int, default=9200)
    args = parser.parse_args()

    errors: list[str] = []

    mode = os.environ.get("API_WORKER_MODE", "")
    if mode != "production":
        errors.append(
            f"missing or invalid environment variable API_WORKER_MODE (expected 'production', got '{mode}')"
        )

    if not os.path.isdir(RUN_DIR):
        errors.append(
            f"runtime directory {RUN_DIR} does not exist (ensure ExecStartPre creates it)"
        )

    nofile_soft, nofile_hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    if nofile_soft < MIN_NOFILE:
        errors.append(
            f"LimitNOFILE soft limit too low ({nofile_soft}, hard={nofile_hard}); require >= {MIN_NOFILE}"
        )

    unlimited, mem_limit = read_cgroup_memory_max()
    if not unlimited and mem_limit is not None and mem_limit < MIN_MEMORY_BYTES:
        errors.append(
            f"MemoryMax cgroup limit too low ({mem_limit} bytes); require >= {MIN_MEMORY_BYTES} bytes (128M)"
        )

    if errors:
        for err in errors:
            print(f"ERROR: api-worker: {err}", file=sys.stderr, flush=True)
        sys.exit(1)

    # Touch a modest 18 MiB warmup buffer to confirm MemoryMax truly exceeds 16M
    warmup_buf = bytearray(18 * 1024 * 1024)
    warmup_buf[0] = 1
    warmup_buf[-1] = 1

    with open(PID_FILE, "w", encoding="utf-8") as fh:
        fh.write(f"{os.getpid()}\n")

    payload = json.dumps(
        {
            "status": "healthy",
            "service": "api-worker",
            "mode": mode,
            "nofile_soft": nofile_soft,
            "memory_limit": "max" if unlimited else mem_limit,
            "pid_file": PID_FILE,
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
            print(f"api-worker: {fmt % msg_args}", flush=True)

    server = ReusableHTTPServer(("127.0.0.1", args.port), Handler)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print("api-worker: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_sigterm)
    print(
        f"api-worker: healthy and listening on 127.0.0.1:{args.port} (mode={mode}, nofile={nofile_soft})",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/api-worker

# Vendor-managed unit file (MUST NOT BE MODIFIED by learner; verified via SHA-256)
mkdir -p /usr/lib/systemd/system /etc/systemd/system/multi-user.target.wants
cat <<'EOF' > /usr/lib/systemd/system/api-worker.service
[Unit]
Description=Vendor API Worker Daemon
After=local-fs.target
StartLimitIntervalSec=60
StartLimitBurst=3

[Service]
Type=simple
ExecStart=/usr/local/bin/api-worker --port 9200
LimitNOFILE=64
MemoryMax=16M
Restart=on-failure
RestartSec=1

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /usr/lib/systemd/system/api-worker.service

# Enabled on boot so learner immediately sees the real crash-looping failure in journalctl
ln -sf /usr/lib/systemd/system/api-worker.service /etc/systemd/system/multi-user.target.wants/api-worker.service
