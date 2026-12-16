import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-broken-backup-cron"

const config: ProblemConfig = {
  id: 141,
  slug: SLUG,
  title: "Repair Stalled Nightly Backup Cron Job",
  description:
    "The nightly backup job (/etc/cron.d/sre-backup and /usr/local/bin/run-backup.sh) has stalled due to a stale lockfile at /var/run/sre-backup.lock, non-executable script permissions, a Bash syntax error, and a broken cron PATH and user column. Diagnose and fix all issues, then run a verified backup archive.",
  difficulty: "easy",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["troubleshooting", "scheduling", "operations", "archives"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
rm -f /var/run/sre-backup.lock
sed -i 's|if \\[ ! -d "\\$BACKUP_DIR" \\]; mkdir -p "\\$BACKUP_DIR"; fi|if [ ! -d "$BACKUP_DIR" ]; then mkdir -p "$BACKUP_DIR"; fi|' /usr/local/bin/run-backup.sh
chmod 0755 /usr/local/bin/run-backup.sh
cat <<'EOF' > /etc/cron.d/sre-backup
SHELL=/bin/bash
PATH=/opt/sre-tools/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 2 * * * root /usr/local/bin/run-backup.sh >> /var/log/sre-backup.log 2>&1
EOF
chown root:root /etc/cron.d/sre-backup
chmod 0644 /etc/cron.d/sre-backup
PATH=/opt/sre-tools/bin:/usr/local/bin:/usr/bin:/bin /usr/local/bin/run-backup.sh`,
    },
    {
      // Trap: fixes script and runs backup cleanly, but leaves /etc/cron.d/sre-backup broken
      testcase: "all",
      pass: false,
      input: `set -e
rm -f /var/run/sre-backup.lock
sed -i 's|if \\[ ! -d "\\$BACKUP_DIR" \\]; mkdir -p "\\$BACKUP_DIR"; fi|if [ ! -d "$BACKUP_DIR" ]; then mkdir -p "$BACKUP_DIR"; fi|' /usr/local/bin/run-backup.sh
chmod 0755 /usr/local/bin/run-backup.sh
PATH=/opt/sre-tools/bin:/usr/local/bin:/usr/bin:/bin /usr/local/bin/run-backup.sh`,
    },
    {
      // Trap: fixes script, cron entry, and lockfile, but never runs the backup to create latest.tar.gz
      testcase: "all",
      pass: false,
      input: `set -e
rm -f /var/run/sre-backup.lock
sed -i 's|if \\[ ! -d "\\$BACKUP_DIR" \\]; mkdir -p "\\$BACKUP_DIR"; fi|if [ ! -d "$BACKUP_DIR" ]; then mkdir -p "$BACKUP_DIR"; fi|' /usr/local/bin/run-backup.sh
chmod 0755 /usr/local/bin/run-backup.sh
cat <<'EOF' > /etc/cron.d/sre-backup
SHELL=/bin/bash
PATH=/opt/sre-tools/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 2 * * * root /usr/local/bin/run-backup.sh >> /var/log/sre-backup.log 2>&1
EOF
chmod 0644 /etc/cron.d/sre-backup`,
    },
  ],
}

export default config
