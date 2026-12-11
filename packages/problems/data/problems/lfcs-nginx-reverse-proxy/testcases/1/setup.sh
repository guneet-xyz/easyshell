#!/usr/bin/env bash
set -euo pipefail

mkdir -p /opt/upstream

cat <<'EOF' > /opt/upstream/app.py
#!/usr/bin/env python3
from http.server import BaseHTTPRequestHandler, HTTPServer


class UpstreamHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/api/info":
            body = b'{"upstream":"app-v2"}'
            self.send_response(200)
        else:
            body = b'{"error":"not found"}'
            self.send_response(404)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Seen-Host", self.headers.get("Host", ""))
        self.send_header("X-Seen-XFF", self.headers.get("X-Forwarded-For", ""))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        return


class ReusableServer(HTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    ReusableServer(("127.0.0.1", 9000), UpstreamHandler).serve_forever()
EOF
chmod 0755 /opt/upstream/app.py

rm -f /etc/nginx/sites-available/app-proxy /etc/nginx/sites-enabled/app-proxy
if [ -f /etc/nginx/sites-available/default ] && [ ! -e /etc/nginx/sites-enabled/default ]; then
  ln -s /etc/nginx/sites-available/default /etc/nginx/sites-enabled/default
fi
