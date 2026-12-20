import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-systemd-timer-unit"

const config: ProblemConfig = {
  id: 112,
  slug: SLUG,
  title: "Author a Systemd Oneshot Service and Calendar Timer",
  description:
    "Create /etc/systemd/system/db-cleanup.service (Type=oneshot, User=dbops) and matching /etc/systemd/system/db-cleanup.timer (daily at 03:15:00, Persistent=true, RandomizedDelaySec=5m), enable the timer symlink, and validate with systemd-analyze verify.",
  difficulty: "medium",
  retired: true,
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "services", "scheduling", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/db-cleanup.service
[Unit]
Description=Nightly Database Cleanup

[Service]
Type=oneshot
User=dbops
ExecStart=/usr/local/bin/db-cleanup.sh
EOF

cat <<'EOF' > /etc/systemd/system/db-cleanup.timer
[Unit]
Description=Run Nightly Database Cleanup at 03:15

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
EOF

mkdir -p /etc/systemd/system/timers.target.wants
ln -sf /etc/systemd/system/db-cleanup.timer /etc/systemd/system/timers.target.wants/db-cleanup.timer
systemd-analyze verify /etc/systemd/system/db-cleanup.service /etc/systemd/system/db-cleanup.timer`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/db-cleanup.service
[Unit]
Description=Database Maintenance Job

[Service]
Type=oneshot
User=dbops
ExecStart=/usr/local/bin/db-cleanup.sh
EOF

cat <<'EOF' > /etc/systemd/system/db-cleanup.timer
[Unit]
Description=Database Maintenance Timer

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
RandomizedDelaySec=5m
Unit=db-cleanup.service

[Install]
WantedBy=timers.target
EOF

systemctl enable db-cleanup.timer
systemd-analyze verify /etc/systemd/system/db-cleanup.service /etc/systemd/system/db-cleanup.timer`,
    },
    {
      // Trap: enabled db-cleanup.service under multi-user.target instead of db-cleanup.timer under timers.target
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/db-cleanup.service
[Unit]
Description=Nightly Database Cleanup

[Service]
Type=oneshot
User=dbops
ExecStart=/usr/local/bin/db-cleanup.sh

[Install]
WantedBy=multi-user.target
EOF

cat <<'EOF' > /etc/systemd/system/db-cleanup.timer
[Unit]
Description=Run Nightly Database Cleanup at 03:15

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
EOF

mkdir -p /etc/systemd/system/multi-user.target.wants
ln -sf /etc/systemd/system/db-cleanup.service /etc/systemd/system/multi-user.target.wants/db-cleanup.service`,
    },
    {
      // Trap: missing Persistent=true and wrong Type=simple on service
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/db-cleanup.service
[Unit]
Description=Nightly Database Cleanup

[Service]
Type=simple
User=dbops
ExecStart=/usr/local/bin/db-cleanup.sh
EOF

cat <<'EOF' > /etc/systemd/system/db-cleanup.timer
[Unit]
Description=Run Nightly Database Cleanup at 03:15

[Timer]
OnCalendar=*-*-* 03:15:00
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
EOF

ln -sf /etc/systemd/system/db-cleanup.timer /etc/systemd/system/timers.target.wants/db-cleanup.timer`,
    },
    {
      // Trap: invalid OnCalendar syntax (cron syntax instead of systemd calendar spec)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/db-cleanup.service
[Unit]
Description=Nightly Database Cleanup

[Service]
Type=oneshot
User=dbops
ExecStart=/usr/local/bin/db-cleanup.sh
EOF

cat <<'EOF' > /etc/systemd/system/db-cleanup.timer
[Unit]
Description=Run Nightly Database Cleanup at 03:15

[Timer]
OnCalendar=15 3 * * *
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
EOF

ln -sf /etc/systemd/system/db-cleanup.timer /etc/systemd/system/timers.target.wants/db-cleanup.timer`,
    },
  ],
}

export default config
