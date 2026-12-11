import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-nginx-reverse-proxy"

const config: ProblemConfig = {
  id: 123,
  slug: SLUG,
  title: "Configure Nginx Reverse Proxy",
  description:
    "Configure an Nginx reverse proxy at /etc/nginx/sites-available/app-proxy listening on 127.0.0.1:8080, forwarding /api/ with Host and X-Forwarded-For headers to http://127.0.0.1:9000.",
  difficulty: "medium",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "networking", "nginx", "reverse-proxy", "http"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app-proxy
server {
    listen 127.0.0.1:8080;
    server_name _;

    location /api/ {
        proxy_pass http://127.0.0.1:9000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/app-proxy /etc/nginx/sites-enabled/app-proxy
nginx -t
nginx`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app-proxy
server {
    listen 127.0.0.1:8080;
    server_name localhost;

    location /api/ {
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_pass http://127.0.0.1:9000;
    }
}
EOF
rm -f /etc/nginx/sites-enabled/default
ln -s /etc/nginx/sites-available/app-proxy /etc/nginx/sites-enabled/app-proxy
nginx -t
nginx`,
    },
    {
      // Trap: trailing slash on proxy_pass strips /api/ so upstream receives /info -> 404
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app-proxy
server {
    listen 127.0.0.1:8080;
    server_name _;

    location /api/ {
        proxy_pass http://127.0.0.1:9000/;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/app-proxy /etc/nginx/sites-enabled/app-proxy
nginx -t
nginx`,
    },
    {
      // Trap: omits Host and X-Forwarded-For proxy headers
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app-proxy
server {
    listen 127.0.0.1:8080;
    server_name _;

    location /api/ {
        proxy_pass http://127.0.0.1:9000;
    }
}
EOF
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/app-proxy /etc/nginx/sites-enabled/app-proxy
nginx -t
nginx`,
    },
    {
      // Trap: forgets to remove /etc/nginx/sites-enabled/default
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app-proxy
server {
    listen 127.0.0.1:8080;
    server_name _;

    location /api/ {
        proxy_pass http://127.0.0.1:9000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF
ln -sf /etc/nginx/sites-available/app-proxy /etc/nginx/sites-enabled/app-proxy
nginx -t
nginx`,
    },
  ],
}

export default config
