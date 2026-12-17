import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-socket-activation"

const config: ProblemConfig = {
  id: 145,
  slug: SLUG,
  title: "Configure On-Demand Systemd Socket Activation",
  description:
    "Configure systemd socket activation for /usr/local/bin/echo-healthd by authoring /etc/systemd/system/echo-healthd.socket (ListenStream=127.0.0.1:9300, Accept=no) and /etc/systemd/system/echo-healthd.service, enabling only the .socket unit so systemd spawns the daemon on demand when a client connects.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["services", "networking", "operations", "http"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/echo-healthd.socket
[Unit]
Description=Echo Health Daemon Socket

[Socket]
ListenStream=127.0.0.1:9300
Accept=no

[Install]
WantedBy=sockets.target
EOF

cat <<'EOF' > /etc/systemd/system/echo-healthd.service
[Unit]
Description=Socket-Activated Echo Health Daemon
Requires=echo-healthd.socket
After=echo-healthd.socket

[Service]
Type=simple
ExecStart=/usr/local/bin/echo-healthd
NonBlocking=true
EOF

systemctl daemon-reload
systemctl enable --now echo-healthd.socket`,
    },
    {
      // Trap: starts/enables echo-healthd.service eagerly and never enables the socket unit
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/echo-healthd.socket
[Unit]
Description=Echo Health Daemon Socket

[Socket]
ListenStream=127.0.0.1:9300
Accept=no

[Install]
WantedBy=sockets.target
EOF

cat <<'EOF' > /etc/systemd/system/echo-healthd.service
[Unit]
Description=Socket-Activated Echo Health Daemon
Requires=echo-healthd.socket

[Service]
Type=simple
ExecStart=/usr/local/bin/echo-healthd

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now echo-healthd.service`,
    },
  ],
}

export default config
