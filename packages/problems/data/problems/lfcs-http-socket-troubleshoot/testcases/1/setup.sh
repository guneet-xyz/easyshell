#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/metrics-app /etc/healthcheck /var/log/healthcheck
rm -f /var/log/healthcheck/result.txt

cat <<'EOF' > /opt/metrics-app/server.py
#!/usr/bin/env python3
from http.server import BaseHTTPRequestHandler, HTTPServer


class MetricsHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/healthz":
            body = b'{"component":"metrics-app","status":"healthy"}'
            self.send_response(200)
        else:
            body = b'{"error":"not found","hint":"try /healthz"}'
            self.send_response(404)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        return


class ReusableServer(HTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    ReusableServer(("127.0.0.1", 18090), MetricsHandler).serve_forever()
EOF
chmod 0755 /opt/metrics-app/server.py

cat <<'EOF' > /etc/healthcheck/targets.conf
# Metrics service target configuration
TARGET_HOST=metrics.local
TARGET_PORT=18080
TARGET_PATH=/health
EOF
chmod 0644 /etc/healthcheck/targets.conf

cat <<'EOF' > /usr/local/bin/verify-targets.sh
#!/usr/bin/env bash
set -euo pipefail

CONF="/etc/healthcheck/targets.conf"
if [[ ! -r "$CONF" ]]; then
  echo "HEALTHCHECK FAIL missing $CONF" >&2
  exit 1
fi

# shellcheck disable=SC1090
source "$CONF"

if ! getent hosts "$TARGET_HOST" >/dev/null 2>&1; then
  echo "HEALTHCHECK FAIL cannot resolve $TARGET_HOST" >&2
  exit 1
fi

URL="http://${TARGET_HOST}:${TARGET_PORT}${TARGET_PATH}"
BODY=$(curl -fsS --max-time 3 "$URL") || {
  echo "HEALTHCHECK FAIL request failed for $URL" >&2
  exit 1
}

if [[ "$BODY" != *'"status":"healthy"'* ]]; then
  echo "HEALTHCHECK FAIL unexpected payload from $URL" >&2
  exit 1
fi

echo "HEALTHCHECK PASS $URL"
EOF
chmod 0755 /usr/local/bin/verify-targets.sh
