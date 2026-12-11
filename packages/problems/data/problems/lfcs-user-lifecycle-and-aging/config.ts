import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-user-lifecycle-and-aging"

const config: ProblemConfig = {
  id: 92,
  slug: SLUG,
  title: "User Lifecycle and Password Aging",
  description:
    "Provision the local developers group and user carol with a fixed UID, GECOS comment, bash shell, password aging policy, and account expiration date.",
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
  tags: ["lfcs", "users", "groups", "chage", "useradd", "aging"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd developers
useradd -m -d /home/carol -u 2100 -c "Carol Engineer" -s /bin/bash -G developers carol
chage -m 7 -M 90 -W 14 -E 2030-12-31 carol`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd -f developers
useradd -m -u 2100 -s /bin/bash carol
usermod -c "Carol Engineer" -aG developers -e 2030-12-31 carol
chage -M 90 -m 7 -W 14 carol`,
    },
    {
      // Trap: missing password aging policy (chage not run)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd developers
useradd -m -u 2100 -c "Carol Engineer" -s /bin/bash -G developers carol`,
    },
    {
      // Trap: wrong UID (auto-assigned instead of 2100) and missing expiration date
      testcase: "all",
      pass: false,
      input: `set -e
groupadd developers
useradd -m -c "Carol Engineer" -s /bin/bash -G developers carol
chage -m 7 -M 90 -W 14 carol`,
    },
    {
      // Trap: assigned developers as primary group (-g) instead of supplementary group (-G)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd developers
useradd -m -u 2100 -c "Carol Engineer" -s /bin/bash -g developers carol
chage -m 7 -M 90 -W 14 -E 2030-12-31 carol`,
    },
  ],
}

export default config
