import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-fix-broken-passwd-permissions"

const config: ProblemConfig = {
  id: 100,
  slug: SLUG,
  title: "Repair Broken Account and Orphaned File Permissions",
  description:
    "Audit and remediate insecure permissions on /etc/passwd, /etc/shadow, /etc/gshadow, and /home/dana, and reassign orphaned files under /srv/data to dana:dana.",
  difficulty: "hard",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: [
    "lfcs",
    "security",
    "permissions",
    "passwd",
    "shadow",
    "find",
    "troubleshooting",
  ],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
chown root:root /etc/passwd && chmod 0644 /etc/passwd
chown root:shadow /etc/shadow && chmod 0640 /etc/shadow
chown root:shadow /etc/gshadow && chmod 0640 /etc/gshadow
chown dana:dana /home/dana && chmod 0750 /home/dana
find /srv/data -nouser -exec chown dana:dana {} +`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
chmod 0644 /etc/passwd
chown root:shadow /etc/shadow /etc/gshadow
chmod 0640 /etc/shadow /etc/gshadow
chown dana:dana /home/dana
chmod 0750 /home/dana
find /srv/data \\( -nouser -o -nogroup \\) -print0 | xargs -0 -r chown dana:dana`,
    },
    {
      // Trap: forgot to fix /etc/gshadow ownership/permissions
      testcase: "all",
      pass: false,
      input: `set -e
chown root:root /etc/passwd && chmod 0644 /etc/passwd
chown root:shadow /etc/shadow && chmod 0640 /etc/shadow
chown dana:dana /home/dana && chmod 0750 /home/dana
find /srv/data -nouser -exec chown dana:dana {} +`,
    },
    {
      // Trap: blindly ran chown -R dana:dana /srv/data (clobbered root:root README.md)
      testcase: "all",
      pass: false,
      input: `set -e
chown root:root /etc/passwd && chmod 0644 /etc/passwd
chown root:shadow /etc/shadow && chmod 0640 /etc/shadow
chown root:shadow /etc/gshadow && chmod 0640 /etc/gshadow
chown dana:dana /home/dana && chmod 0750 /home/dana
chown -R dana:dana /srv/data`,
    },
    {
      // Trap: fixed shadow mode 0640 but left group as root instead of shadow, and left /home/dana as 0755
      testcase: "all",
      pass: false,
      input: `set -e
chmod 0644 /etc/passwd
chmod 0640 /etc/shadow /etc/gshadow
chown dana:dana /home/dana && chmod 0755 /home/dana
find /srv/data -nouser -exec chown dana:dana {} +`,
    },
  ],
}

export default config
