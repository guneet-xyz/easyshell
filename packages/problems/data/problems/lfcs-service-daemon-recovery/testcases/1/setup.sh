#!/usr/bin/env bash
set -euo pipefail

if ! id -u invsvc >/dev/null 2>&1; then
  useradd -r -m -s /bin/bash invsvc
fi

mkdir -p /etc/inventory /run/inventory /var/log/inventory /usr/local/lib/inventory

# Defect 1: invalid TCP port (99999 instead of 18080)
cat <<'EOF' > /etc/inventory/daemon.conf
HOST=127.0.0.1
PORT=99999
LOG_FILE=/var/log/inventory/daemon.log
LOCK_FILE=/run/inventory/daemon.lock
EOF
chown root:root /etc/inventory/daemon.conf
chmod 0644 /etc/inventory/daemon.conf

# Defect 2: stale lockfile left behind from a dead PID
chown invsvc:invsvc /run/inventory
chmod 0755 /run/inventory
printf '99991\n' > /run/inventory/daemon.lock
chown root:root /run/inventory/daemon.lock
chmod 0644 /run/inventory/daemon.lock

# Defect 3: /var/log/inventory owned by root:root (0750), unwritable by invsvc
printf '2026-12-10T22:00:00Z ERROR previous shutdown ungraceful\n' > /var/log/inventory/daemon.log
chown -R root:root /var/log/inventory
chmod 0750 /var/log/inventory
chmod 0640 /var/log/inventory/daemon.log

# Defect 4: preflight helper script is missing the executable bit
cat <<'EOF' > /usr/local/lib/inventory/preflight-check.sh
#!/usr/bin/env bash
set -euo pipefail
echo "preflight-ok"
EOF
chown root:root /usr/local/lib/inventory/preflight-check.sh
chmod 0644 /usr/local/lib/inventory/preflight-check.sh

cat <<'EOF' > /usr/local/bin/inventory-daemon
#!/usr/bin/env python3
import atexit
import os
import signal
import subprocess
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CONF_PATH = "/etc/inventory/daemon.conf"
HELPER_PATH = "/usr/local/lib/inventory/preflight-check.sh"


def load_config(path: str) -> dict[str, str]:
    cfg: dict[str, str] = {}
    with open(path, "r", encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if "=" not in line:
                raise ValueError(f"Malformed config line: {line}")
            k, v = line.split("=", 1)
            cfg[k.strip()] = v.strip()
    return cfg


def fail(msg: str) -> None:
    sys.stderr.write(f"ERROR: {msg}\n")
    sys.stderr.flush()
    sys.exit(1)


def main() -> None:
    daemonize = "--daemon" in sys.argv[1:]

    if not os.path.isfile(CONF_PATH):
        fail(f"missing config file {CONF_PATH}")

    try:
        cfg = load_config(CONF_PATH)
    except Exception as exc:
        fail(f"failed to parse {CONF_PATH}: {exc}")

    host = cfg.get("HOST", "127.0.0.1")
    raw_port = cfg.get("PORT", "")
    log_file = cfg.get("LOG_FILE", "/var/log/inventory/daemon.log")
    lock_file = cfg.get("LOCK_FILE", "/run/inventory/daemon.lock")

    try:
        port = int(raw_port)
        if not (1 <= port <= 65535):
            raise ValueError("port out of range")
    except ValueError:
        fail(f"invalid PORT={raw_port!r} in {CONF_PATH} (must be 1-65535)")

    if not os.path.isfile(HELPER_PATH) or not os.access(HELPER_PATH, os.X_OK):
        fail(f"helper {HELPER_PATH} is not executable")

    res = subprocess.run([HELPER_PATH], capture_output=True, text=True)
    if res.returncode != 0:
        fail(f"preflight helper failed: {res.stderr.strip() or res.stdout.strip()}")

    if os.path.exists(lock_file):
        stale = ""
        try:
            with open(lock_file, "r", encoding="utf-8") as fh:
                stale = fh.read().strip()
        except OSError:
            pass
        fail(
            f"lockfile {lock_file} already exists (stale PID {stale or 'unknown'}); remove stale lock before starting"
        )

    try:
        with open(log_file, "a", encoding="utf-8") as fh:
            fh.write("")
    except OSError as exc:
        fail(f"cannot write log file {log_file}: {exc}")

    try:
        with open(lock_file, "x", encoding="utf-8") as fh:
            fh.write(f"{os.getpid()}\n")
    except OSError as exc:
        fail(f"cannot create lockfile {lock_file}: {exc}")

    if daemonize:
        pid = os.fork()
        if pid > 0:
            sys.exit(0)
        os.setsid()
        with open(lock_file, "w", encoding="utf-8") as fh:
            fh.write(f"{os.getpid()}\n")
        devnull = os.open(os.devnull, os.O_RDWR)
        os.dup2(devnull, 0)
        os.dup2(devnull, 1)
        os.dup2(devnull, 2)
        if devnull > 2:
            os.close(devnull)

    def cleanup_lock() -> None:
        try:
            if os.path.exists(lock_file):
                with open(lock_file, "r", encoding="utf-8") as fh:
                    if fh.read().strip() == str(os.getpid()):
                        os.unlink(lock_file)
        except OSError:
            pass

    atexit.register(cleanup_lock)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path == "/health":
                body = b'{"status":"ok"}'
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_response(404)
                self.end_headers()

        def log_message(self, fmt: str, *args: object) -> None:
            try:
                with open(log_file, "a", encoding="utf-8") as fh:
                    fh.write(f"{time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())} HTTP {fmt % args}\n")
            except OSError:
                pass

    ThreadingHTTPServer.allow_reuse_address = True
    try:
        server = ThreadingHTTPServer((host, port), Handler)
    except OSError as exc:
        cleanup_lock()
        fail(f"failed to bind {host}:{port}: {exc}")

    def handle_term(_signum: int, _frame: object) -> None:
        cleanup_lock()
        os._exit(0)

    signal.signal(signal.SIGTERM, handle_term)
    signal.signal(signal.SIGINT, handle_term)

    with open(log_file, "a", encoding="utf-8") as fh:
        fh.write(
            f"{time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())} INFO inventory-daemon started pid={os.getpid()} listen={host}:{port}\n"
        )

    server.serve_forever()


if __name__ == "__main__":
    main()
EOF
chown root:root /usr/local/bin/inventory-daemon
chmod 0755 /usr/local/bin/inventory-daemon
