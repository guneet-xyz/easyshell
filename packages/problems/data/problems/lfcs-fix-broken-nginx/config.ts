import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-fix-broken-nginx"

const config: ProblemConfig = {
  id: 91,
  slug: SLUG,
  title: "Fix Broken Nginx Site",
  description:
    "Diagnose and repair a broken Nginx virtual host configuration, enable the site, start Nginx, and verify the health endpoint on port 8080.",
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
  tags: ["lfcs", "nginx", "networking", "troubleshooting", "services"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app.conf
server {
    listen 8080;
    server_name localhost;

    root /var/www/app;

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF
ln -sf /etc/nginx/sites-available/app.conf /etc/nginx/sites-enabled/app.conf
nginx -t
nginx`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
sed -i \
  -e 's/listen 8081;/listen 8080;/' \
  -e 's/server_name localhost$/server_name localhost;/' \
  -e 's|/var/www/wrong;|/var/www/app;|' \
  /etc/nginx/sites-available/app.conf
ln -s /etc/nginx/sites-available/app.conf /etc/nginx/sites-enabled/app.conf
nginx -t
nginx`,
    },
    {
      // Trap: config fixed and symlinked, nginx -t passes, but nginx is never started
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app.conf
server {
    listen 8080;
    server_name localhost;

    root /var/www/app;

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF
ln -sf /etc/nginx/sites-available/app.conf /etc/nginx/sites-enabled/app.conf
nginx -t`,
    },
    {
      // Trap: syntax fixed and nginx started, but still listening on wrong port 8081
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app.conf
server {
    listen 8081;
    server_name localhost;

    root /var/www/app;

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF
ln -sf /etc/nginx/sites-available/app.conf /etc/nginx/sites-enabled/app.conf
nginx -t
nginx`,
    },
    {
      // Trap: syntax and port fixed and nginx started, but wrong document root (/var/www/wrong)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/app.conf
server {
    listen 8080;
    server_name localhost;

    root /var/www/wrong;

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF
ln -sf /etc/nginx/sites-available/app.conf /etc/nginx/sites-enabled/app.conf
nginx -t
nginx`,
    },
  ],
}

export default config
