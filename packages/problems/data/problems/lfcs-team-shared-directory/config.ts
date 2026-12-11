import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-team-shared-directory"

const config: ProblemConfig = {
  id: 90,
  slug: SLUG,
  title: "Team Shared Directory",
  description:
    "Provision a local devops group, team user accounts, an SGID shared directory with default POSIX ACLs, and scoped passwordless sudo access.",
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
  tags: ["lfcs", "users", "groups", "acl", "sudo", "permissions"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd devops
useradd -m -s /bin/bash -G devops alice
useradd -m -s /bin/bash -G devops bob
mkdir -p /srv/devops
chown root:devops /srv/devops
chmod 2770 /srv/devops
setfacl -d -m g:devops:rwx /srv/devops
printf 'alice ALL=(root) NOPASSWD: /usr/bin/systemctl\\n' > /etc/sudoers.d/alice
chmod 0440 /etc/sudoers.d/alice
visudo -cf /etc/sudoers.d/alice`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd -f devops
useradd -m -s /bin/bash alice
useradd -m -s /bin/bash bob
usermod -aG devops alice
usermod -aG devops bob
install -d -o root -g devops -m 2770 /srv/devops
setfacl -m d:g:devops:rwx /srv/devops
printf 'alice ALL=(ALL:ALL) NOPASSWD: /usr/bin/systemctl\\n' > /etc/sudoers.d/alice
chown root:root /etc/sudoers.d/alice
chmod 0440 /etc/sudoers.d/alice
visudo -cf /etc/sudoers.d/alice`,
    },
    {
      // Trap: missing SGID bit (0770 instead of 2770)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd devops
useradd -m -s /bin/bash -G devops alice
useradd -m -s /bin/bash -G devops bob
mkdir -p /srv/devops
chown root:devops /srv/devops
chmod 0770 /srv/devops
setfacl -d -m g:devops:rwx /srv/devops
printf 'alice ALL=(root) NOPASSWD: /usr/bin/systemctl\\n' > /etc/sudoers.d/alice
chmod 0440 /etc/sudoers.d/alice`,
    },
    {
      // Trap: access ACL instead of default ACL (-d omitted)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd devops
useradd -m -s /bin/bash -G devops alice
useradd -m -s /bin/bash -G devops bob
mkdir -p /srv/devops
chown root:devops /srv/devops
chmod 2770 /srv/devops
setfacl -m g:devops:rwx /srv/devops
printf 'alice ALL=(root) NOPASSWD: /usr/bin/systemctl\\n' > /etc/sudoers.d/alice
chmod 0440 /etc/sudoers.d/alice`,
    },
    {
      // Trap: invalid sudoers syntax and wrong permissions
      testcase: "all",
      pass: false,
      input: `set -e
groupadd devops
useradd -m -s /bin/bash -G devops alice
useradd -m -s /bin/bash -G devops bob
mkdir -p /srv/devops
chown root:devops /srv/devops
chmod 2770 /srv/devops
setfacl -d -m g:devops:rwx /srv/devops
printf 'alice ALL=(root) NOPASSWD /usr/bin/systemctl\\n' > /etc/sudoers.d/alice
chmod 0644 /etc/sudoers.d/alice`,
    },
    {
      // Trap: overly permissive NOPASSWD: ALL instead of /usr/bin/systemctl
      testcase: "all",
      pass: false,
      input: `set -e
groupadd devops
useradd -m -s /bin/bash -G devops alice
useradd -m -s /bin/bash -G devops bob
mkdir -p /srv/devops
chown root:devops /srv/devops
chmod 2770 /srv/devops
setfacl -d -m g:devops:rwx /srv/devops
printf 'alice ALL=(ALL) NOPASSWD: ALL\\n' > /etc/sudoers.d/alice
chmod 0440 /etc/sudoers.d/alice`,
    },
  ],
}

export default config
