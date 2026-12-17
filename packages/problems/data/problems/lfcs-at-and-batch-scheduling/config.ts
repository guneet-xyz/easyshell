import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-at-and-batch-scheduling"

const config: ProblemConfig = {
  id: 166,
  slug: SLUG,
  title: "Configure atd Access Control and Schedule One-Off Jobs with at",
  description:
    "The atd daemon is currently disabled and /etc/at.deny permits all non-listed users (including contractor) to schedule jobs. Enable and start atd.service, restrict at access strictly to root and opsadmin via /etc/at.allow (removing /etc/at.deny), and schedule a one-off at job as opsadmin to run /usr/local/bin/nightly-report.",
  difficulty: "easy",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "scheduling", "operations", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
systemctl enable --now atd
printf 'root\nopsadmin\n' > /etc/at.allow
chmod 0644 /etc/at.allow
rm -f /etc/at.deny
printf '/usr/local/bin/nightly-report\n' | su -s /bin/bash - opsadmin -c 'at now + 2 hours'`,
    },
    {
      // Trap: enabled atd and scheduled the job as opsadmin, but forgot to restrict access via /etc/at.allow (leaving contractor allowed)
      testcase: "all",
      pass: false,
      input: `set -e
systemctl enable --now atd
printf '/usr/local/bin/nightly-report\n' | su -s /bin/bash - opsadmin -c 'at now + 2 hours'`,
    },
  ],
}

export default config
