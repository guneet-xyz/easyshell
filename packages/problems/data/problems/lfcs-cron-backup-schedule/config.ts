import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-cron-backup-schedule"

const config: ProblemConfig = {
  id: 110,
  slug: SLUG,
  title: "Configure System and User Cron Schedules",
  description:
    "Make /usr/local/bin/run-backup.sh executable, schedule it daily at 02:30 as backupops in /etc/cron.d/nightly-backup (0644 root:root), and add a 15-minute health-ping job to backupops's user crontab.",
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
  tags: ["lfcs", "cron", "scheduling", "automation", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
chmod 0755 /usr/local/bin/run-backup.sh
cat <<'EOF' > /etc/cron.d/nightly-backup
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
30 2 * * * backupops /usr/local/bin/run-backup.sh
EOF
chown root:root /etc/cron.d/nightly-backup
chmod 0644 /etc/cron.d/nightly-backup
printf '*/15 * * * * /usr/local/bin/health-ping.sh\n' | crontab -u backupops -`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
chmod +x /usr/local/bin/run-backup.sh
printf '30 02 * * * backupops /usr/local/bin/run-backup.sh\n' > /etc/cron.d/nightly-backup
chown root:root /etc/cron.d/nightly-backup
chmod 644 /etc/cron.d/nightly-backup
su - backupops -c 'printf "*/15 * * * * /usr/local/bin/health-ping.sh\n" | crontab -'`,
    },
    {
      // Trap: missing username field in /etc/cron.d/nightly-backup
      testcase: "all",
      pass: false,
      input: `set -e
chmod 0755 /usr/local/bin/run-backup.sh
printf '30 2 * * * /usr/local/bin/run-backup.sh\n' > /etc/cron.d/nightly-backup
chown root:root /etc/cron.d/nightly-backup
chmod 0644 /etc/cron.d/nightly-backup
printf '*/15 * * * * /usr/local/bin/health-ping.sh\n' | crontab -u backupops -`,
    },
    {
      // Trap: forgot to make /usr/local/bin/run-backup.sh executable
      testcase: "all",
      pass: false,
      input: `set -e
printf '30 2 * * * backupops /usr/local/bin/run-backup.sh\n' > /etc/cron.d/nightly-backup
chown root:root /etc/cron.d/nightly-backup
chmod 0644 /etc/cron.d/nightly-backup
printf '*/15 * * * * /usr/local/bin/health-ping.sh\n' | crontab -u backupops -`,
    },
    {
      // Trap: installed user crontab under root instead of backupops
      testcase: "all",
      pass: false,
      input: `set -e
chmod 0755 /usr/local/bin/run-backup.sh
printf '30 2 * * * backupops /usr/local/bin/run-backup.sh\n' > /etc/cron.d/nightly-backup
chown root:root /etc/cron.d/nightly-backup
chmod 0644 /etc/cron.d/nightly-backup
printf '*/15 * * * * /usr/local/bin/health-ping.sh\n' | crontab -`,
    },
  ],
}

export default config
