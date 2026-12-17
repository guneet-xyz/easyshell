import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-timer-log-rotator"

const config: ProblemConfig = {
  id: 143,
  slug: SLUG,
  title: "Schedule an Audit Snapshot with a Systemd Timer",
  description:
    "Author /etc/systemd/system/audit-snapshot.service (Type=oneshot running /usr/local/bin/audit-snapshot) and /etc/systemd/system/audit-snapshot.timer (every 15 minutes via OnCalendar=*:0/15, Persistent=true), validate with systemd-analyze verify, enable and start the timer, and verify live execution and journald logs.",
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
  tags: ["services", "scheduling", "operations", "logs"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/audit-snapshot.service
[Unit]
Description=Capture System Audit Snapshot

[Service]
Type=oneshot
ExecStart=/usr/local/bin/audit-snapshot
EOF

cat <<'EOF' > /etc/systemd/system/audit-snapshot.timer
[Unit]
Description=Run System Audit Snapshot Every 15 Minutes

[Timer]
OnCalendar=*:0/15
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now audit-snapshot.timer
systemctl start audit-snapshot.service`,
    },
    {
      // Trap: created service and timer but forgot Persistent=true and never enabled/started the timer
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/audit-snapshot.service
[Unit]
Description=Capture System Audit Snapshot

[Service]
Type=oneshot
ExecStart=/usr/local/bin/audit-snapshot
EOF

cat <<'EOF' > /etc/systemd/system/audit-snapshot.timer
[Unit]
Description=Run System Audit Snapshot Every 15 Minutes

[Timer]
OnCalendar=*:0/15

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload`,
    },
  ],
}

export default config
