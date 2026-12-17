import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-journald-persist-and-targets"

const config: ProblemConfig = {
  id: 165,
  slug: SLUG,
  title: "Configure Persistent systemd-journald Storage and a Custom Target",
  description:
    "systemd-journald is currently volatile-only and no custom app-stack.target exists. Configure persistent journald logging via /etc/systemd/journald.conf.d/persistent.conf (Storage=persistent, SystemMaxUse=128M, MaxRetentionSec=7day), create /var/log/journal and flush logs to disk, then author /etc/systemd/system/app-stack.target (Requires=multi-user.target, After=multi-user.target, AllowIsolate=yes), wire app-worker.service to be wanted by it, and start app-stack.target.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "operations", "services", "logs"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /etc/systemd/journald.conf.d /var/log/journal
cat <<'EOF' > /etc/systemd/journald.conf.d/persistent.conf
[Journal]
Storage=persistent
SystemMaxUse=128M
MaxRetentionSec=7day
EOF
systemctl restart systemd-journald
journalctl --flush

cat <<'EOF' > /etc/systemd/system/app-stack.target
[Unit]
Description=Application Stack Custom Target
Requires=multi-user.target
After=multi-user.target
AllowIsolate=yes
EOF

systemctl daemon-reload
systemctl enable app-worker.service
systemctl start app-stack.target`,
    },
    {
      // Trap: wrote persistent.conf and app-stack.target, but forgot to create /var/log/journal and restart/flush systemd-journald
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /etc/systemd/journald.conf.d
cat <<'EOF' > /etc/systemd/journald.conf.d/persistent.conf
[Journal]
Storage=persistent
SystemMaxUse=128M
MaxRetentionSec=7day
EOF

cat <<'EOF' > /etc/systemd/system/app-stack.target
[Unit]
Description=Application Stack Custom Target
Requires=multi-user.target
After=multi-user.target
AllowIsolate=yes
EOF

systemctl daemon-reload
systemctl enable app-worker.service
systemctl start app-stack.target`,
    },
  ],
}

export default config
