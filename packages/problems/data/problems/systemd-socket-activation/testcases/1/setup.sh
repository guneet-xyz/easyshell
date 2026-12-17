#!/usr/bin/env bash
set -euo pipefail

cat <<'EOF' > /usr/local/bin/echo-healthd
#!/usr/bin/env python3
import json
import os
import signal
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SD_LISTEN_FDS_START = 3


class SocketActivatedHTTPServer(ThreadingHTTPServer):
    def __init__(
        self,
        sock: socket.socket,
        handler_cls: type[BaseHTTPRequestHandler],
    ) -> None:
        super().__init__(sock.getsockname(), handler_cls, bind_and_activate=False)
        self.socket = sock

    def get_request(self) -> tuple[socket.socket, object]:
        conn, addr = self.socket.accept()
        conn.setblocking(True)
        return conn, addr


def main() -> None:
    try:
        listen_fds = int(os.environ.get("LISTEN_FDS", "0"))
    except ValueError:
        listen_fds = 0
    try:
        listen_pid = int(os.environ.get("LISTEN_PID", "0"))
    except ValueError:
        listen_pid = 0

    if listen_fds < 1 or listen_pid != os.getpid():
        print(
            f"FATAL: echo-healthd requires systemd socket activation "
            f"(LISTEN_FDS={listen_fds}, LISTEN_PID={listen_pid}, pid={os.getpid()})",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    sock = socket.socket(fileno=SD_LISTEN_FDS_START)
    sock.setblocking(True)
    bound_addr = sock.getsockname()

    payload = json.dumps(
        {
            "status": "ok",
            "service": "echo-healthd",
            "socket_activated": True,
            "listen_fds": listen_fds,
            "pid": os.getpid(),
        }
    ).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path in ("/", "/health"):
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, fmt: str, *msg_args: object) -> None:
            print(f"echo-healthd: {fmt % msg_args}", flush=True)

    server = SocketActivatedHTTPServer(sock, Handler)

    def handle_sigterm(_signum: int, _frame: object) -> None:
        print("echo-healthd: received SIGTERM, shutting down", flush=True)
        sys.exit(0)

    signal.signal(signal.SIGTERM, handle_sigterm)
    print(
        f"echo-healthd: socket-activated on {bound_addr} (LISTEN_FDS={listen_fds}, pid={os.getpid()})",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chmod 0755 /usr/local/bin/echo-healthd
