import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-nginx-tls-self-signed"

const config: ProblemConfig = {
  id: 124,
  slug: SLUG,
  title: "Configure Nginx HTTPS with Self-Signed TLS",
  description:
    "Generate a self-signed TLS certificate for portal.local, configure Nginx to serve HTTPS on 127.0.0.1:8443 from /var/www/portal and redirect HTTP on 127.0.0.1:8080 with 301.",
  difficulty: "hard",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "networking", "nginx", "tls", "openssl", "https"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/ssl/private/portal.key \
  -out /etc/ssl/certs/portal.crt \
  -subj "/CN=portal.local"
chmod 0600 /etc/ssl/private/portal.key
chmod 0644 /etc/ssl/certs/portal.crt

cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    server_name portal.local;
    return 301 https://portal.local:8443$request_uri;
}

server {
    listen 127.0.0.1:8443 ssl;
    server_name portal.local;

    ssl_certificate /etc/ssl/certs/portal.crt;
    ssl_certificate_key /etc/ssl/private/portal.key;

    root /var/www/portal;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF
ln -sf /etc/nginx/sites-available/portal /etc/nginx/sites-enabled/portal
nginx -t
nginx`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 90 \
  -keyout /etc/ssl/private/portal.key \
  -out /etc/ssl/certs/portal.crt \
  -subj "/O=Ops/CN=portal.local"
chmod 0600 /etc/ssl/private/portal.key

cat <<'EOF' > /etc/nginx/conf.d/portal.conf
server {
    listen 127.0.0.1:8080;
    server_name portal.local;
    return 301 https://portal.local:8443$request_uri;
}

server {
    listen 127.0.0.1:8443 ssl;
    server_name portal.local;
    ssl_certificate /etc/ssl/certs/portal.crt;
    ssl_certificate_key /etc/ssl/private/portal.key;
    root /var/www/portal;
    index index.html;
}
EOF
nginx -t
nginx`,
    },
    {
      // Trap: private key has overly permissive 0644 mode
      testcase: "all",
      pass: false,
      input: `set -e
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/ssl/private/portal.key \
  -out /etc/ssl/certs/portal.crt \
  -subj "/CN=portal.local"
chmod 0644 /etc/ssl/private/portal.key

cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    return 301 https://portal.local:8443$request_uri;
}
server {
    listen 127.0.0.1:8443 ssl;
    ssl_certificate /etc/ssl/certs/portal.crt;
    ssl_certificate_key /etc/ssl/private/portal.key;
    root /var/www/portal;
    index index.html;
}
EOF
ln -sf /etc/nginx/sites-available/portal /etc/nginx/sites-enabled/portal
nginx -t
nginx`,
    },
    {
      // Trap: HTTP redirect uses 302 and drops $request_uri
      testcase: "all",
      pass: false,
      input: `set -e
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/ssl/private/portal.key \
  -out /etc/ssl/certs/portal.crt \
  -subj "/CN=portal.local"
chmod 0600 /etc/ssl/private/portal.key

cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    return 302 https://portal.local:8443/;
}
server {
    listen 127.0.0.1:8443 ssl;
    ssl_certificate /etc/ssl/certs/portal.crt;
    ssl_certificate_key /etc/ssl/private/portal.key;
    root /var/www/portal;
    index index.html;
}
EOF
ln -sf /etc/nginx/sites-available/portal /etc/nginx/sites-enabled/portal
nginx -t
nginx`,
    },
    {
      // Trap: wrong certificate CN (localhost instead of portal.local)
      testcase: "all",
      pass: false,
      input: `set -e
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/ssl/private/portal.key \
  -out /etc/ssl/certs/portal.crt \
  -subj "/CN=localhost"
chmod 0600 /etc/ssl/private/portal.key

cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    return 301 https://portal.local:8443$request_uri;
}
server {
    listen 127.0.0.1:8443 ssl;
    ssl_certificate /etc/ssl/certs/portal.crt;
    ssl_certificate_key /etc/ssl/private/portal.key;
    root /var/www/portal;
    index index.html;
}
EOF
ln -sf /etc/nginx/sites-available/portal /etc/nginx/sites-enabled/portal
nginx -t
nginx`,
    },
  ],
}

export default config
