#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/rogue /opt/billing-api

cat <<'EOF' > /opt/rogue/placeholder-listener.py
#!/usr/bin/env python3
from http.server import BaseHTTPRequestHandler, HTTPServer


class RogueHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = b'{"error":"rogue-placeholder"}'
        self.send_response(503)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        return


class ReusableServer(HTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    ReusableServer(("127.0.0.1", 8085), RogueHandler).serve_forever()
EOF
chmod 0755 /opt/rogue/placeholder-listener.py

cat <<'EOF' > /opt/billing-api/server.py
#!/usr/bin/env python3
from http.server import BaseHTTPRequestHandler, HTTPServer


class BillingHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/status":
            body = b'{"service":"billing-api","ok":true}'
            self.send_response(200)
        else:
            body = b'{"error":"not found"}'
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
    ReusableServer(("127.0.0.1", 8085), BillingHandler).serve_forever()
EOF
chmod 0755 /opt/billing-api/server.py

cat <<'EOF' > /usr/local/bin/start-api.sh
#!/usr/bin/env bash
set -euo pipefail

if ss -tln | grep -Eq '127\.0\.0\.1:8085[[:space:]]'; then
  echo "ERROR: Cannot start billing-api: address 127.0.0.1:8085 is already in use." >&2
  exit 1
fi

nohup python3 /opt/billing-api/server.py </dev/null >/var/log/billing-api.log 2>&1 &

for _ in $(seq 1 30); do
  if curl -fsS --max-time 1 http://127.0.0.1:8085/status >/dev/null 2>&1; then
    echo "billing-api started on 127.0.0.1:8085"
    exit 0
  fi
  sleep 0.1
done

echo "ERROR: billing-api failed to become ready on 127.0.0.1:8085" >&2
exit 1
EOF
chmod 0755 /usr/local/bin/start-api.sh
