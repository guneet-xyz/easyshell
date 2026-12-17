#!/usr/bin/env bash
set -euo pipefail

cat <<'EOF' > /usr/local/bin/shard-worker
#!/usr/bin/env python3
import argparse
import json
import os
import signal
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


def main() -> None:
    parser = argparse.ArgumentParser(description="Multi-Instance Shard Worker")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--data-dir", type=str, required=True)
    args = parser.parse_args()

    if not os.path.isdir(args.data_dir):
        print(
            f"FATAL: data directory '{args.data_dir}' does not exist "
            f"(configure StateDirectory= or ExecStartPre=)",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    shard_id = str(args.port)
    meta = {
        "status": "ok",
        "service": "shard-worker",
        "shard": shard_id,
        "port": args.port,
        "data_dir": os.path.abspath(args.data_dir),
        "pid": os.getpid(),
    }

    marker_path = os.path.join(args.data_dir, "shard.json")
    with open(marker_path, "w", encoding="utf-8") as fh:
        json.dump(meta, fh)
        fh.write("\n")

    payload = json.dumps(meta).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path in ("/status", "/health"):
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, fmt: str, *msg_args: object) -> None:
            print(f"shard-worker[{shard_id}]: {fmt % msg_args}", flush=True)

    server = ReusableHTTPServer(("127.0.0.1", args.port), Handler)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print(f"shard-worker[{shard_id}]: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_sigterm)
    print(
        f"shard-worker[{shard_id}]: listening on 127.0.0.1:{args.port} with data_dir={meta['data_dir']}",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/shard-worker
