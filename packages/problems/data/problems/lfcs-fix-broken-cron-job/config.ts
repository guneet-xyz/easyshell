import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-fix-broken-cron-job"

const config: ProblemConfig = {
  id: 116,
  slug: SLUG,
  title: "Troubleshoot and Repair a Broken Cron Job",
  description:
    "Diagnose and repair a broken /etc/cron.d/report-sync schedule and /usr/local/bin/report-sync.sh script (missing username, CRLF line endings, non-executable mode, missing PATH, and wrong /var/spool/reports ownership), then run it as reportbot.",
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
  tags: ["lfcs", "cron", "troubleshooting", "permissions", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
sed -i 's/\\r$//' /usr/local/bin/report-sync.sh
sed -i '2a export PATH="/opt/reporting/bin:/usr/local/bin:/usr/bin:/bin"' /usr/local/bin/report-sync.sh
chmod 0755 /usr/local/bin/report-sync.sh
cat <<'EOF' > /etc/cron.d/report-sync
SHELL=/bin/bash
PATH=/opt/reporting/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/10 * * * * reportbot /usr/local/bin/report-sync.sh
EOF
chown root:root /etc/cron.d/report-sync
chmod 0644 /etc/cron.d/report-sync
chown -R reportbot:reportbot /var/spool/reports
su -s /bin/bash reportbot -c '/usr/local/bin/report-sync.sh'`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
tr -d '\\r' < /usr/local/bin/report-sync.sh > /tmp/report-sync.clean
mv /tmp/report-sync.clean /usr/local/bin/report-sync.sh
chmod +x /usr/local/bin/report-sync.sh
cat <<'EOF' > /etc/cron.d/report-sync
PATH=/opt/reporting/bin:/usr/local/bin:/usr/bin:/bin
*/10 * * * * reportbot /usr/local/bin/report-sync.sh
EOF
chmod 0644 /etc/cron.d/report-sync
chown reportbot:reportbot /var/spool/reports
su -s /bin/sh reportbot -c 'PATH=/opt/reporting/bin:/usr/bin:/bin /usr/local/bin/report-sync.sh'`,
    },
    {
      // Trap: fixed script and ran as root instead of reportbot, leaving /var/spool/reports owned by root
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/\\r$//' /usr/local/bin/report-sync.sh
sed -i '2a export PATH="/opt/reporting/bin:/usr/bin:/bin"' /usr/local/bin/report-sync.sh
chmod 0755 /usr/local/bin/report-sync.sh
printf '*/10 * * * * reportbot /usr/local/bin/report-sync.sh\n' > /etc/cron.d/report-sync
chmod 0644 /etc/cron.d/report-sync
/usr/local/bin/report-sync.sh`,
    },
    {
      // Trap: fixed script, ownership, and ran as reportbot, but forgot username in /etc/cron.d/report-sync
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/\\r$//' /usr/local/bin/report-sync.sh
sed -i '2a export PATH="/opt/reporting/bin:/usr/bin:/bin"' /usr/local/bin/report-sync.sh
chmod 0755 /usr/local/bin/report-sync.sh
chown reportbot:reportbot /var/spool/reports
su -s /bin/bash reportbot -c '/usr/local/bin/report-sync.sh'`,
    },
    {
      // Trap: fixed everything except forgot PATH for fmt-report (manually faked latest.txt)
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/\\r$//' /usr/local/bin/report-sync.sh
chmod 0755 /usr/local/bin/report-sync.sh
printf '*/10 * * * * reportbot /usr/local/bin/report-sync.sh\n' > /etc/cron.d/report-sync
chmod 0644 /etc/cron.d/report-sync
chown reportbot:reportbot /var/spool/reports
su -s /bin/bash reportbot -c 'printf "REPORT_STATUS=synced\n" > /var/spool/reports/latest.txt'`,
    },
  ],
}

export default config
