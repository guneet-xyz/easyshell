import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-path-unit-watcher"

const config: ProblemConfig = {
  id: 149,
  slug: SLUG,
  title: "Auto-Reload a Daemon on Config Changes with a Systemd Path Unit",
  description:
    "Configure automatic zero-downtime config reloads for app-router.service by authoring /etc/systemd/system/app-router-reload.path (PathModified=/etc/app-router/routes.conf) and /etc/systemd/system/app-router-reload.service (Type=oneshot running /usr/local/bin/reload-router), enabling the path unit, and verifying live reload on file modification.",
  difficulty: "hard",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["services", "operations", "files", "http"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/app-router-reload.service
[Unit]
Description=Reload App Router Configuration

[Service]
Type=oneshot
ExecStart=/usr/local/bin/reload-router
EOF

cat <<'EOF' > /etc/systemd/system/app-router-reload.path
[Unit]
Description=Watch App Router Routes Configuration

[Path]
PathModified=/etc/app-router/routes.conf

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now app-router-reload.path`,
    },
    {
      // Trap: uses PathExists= instead of PathModified= so subsequent edits to routes.conf never re-trigger reload
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/app-router-reload.service
[Unit]
Description=Reload App Router Configuration

[Service]
Type=oneshot
ExecStart=/usr/local/bin/reload-router
EOF

cat <<'EOF' > /etc/systemd/system/app-router-reload.path
[Unit]
Description=Watch App Router Routes Configuration

[Path]
PathExists=/etc/app-router/routes.conf

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now app-router-reload.path`,
    },
  ],
}

export default config
