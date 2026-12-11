import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-lock-and-offboard-user"

const config: ProblemConfig = {
  id: 93,
  slug: SLUG,
  title: "Lock and Offboard a User",
  description:
    "Offboard user former by locking the account, setting /usr/sbin/nologin, removing sudo membership, and archiving /home/former/work to /srv/archive/former owned by archive:archive.",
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
  tags: ["lfcs", "users", "groups", "offboarding", "usermod", "permissions"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
usermod -L -s /usr/sbin/nologin former
gpasswd -d former sudo
mkdir -p /srv/archive/former
cp -a /home/former/work/. /srv/archive/former/
chown -R archive:archive /srv/archive/former`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
passwd -l former
chsh -s /usr/sbin/nologin former
deluser former sudo
mkdir -p /srv/archive
mv /home/former/work /srv/archive/former
chown -R archive:archive /srv/archive/former`,
    },
    {
      // Trap: forgot to lock the account password
      testcase: "all",
      pass: false,
      input: `set -e
usermod -s /usr/sbin/nologin former
gpasswd -d former sudo
mkdir -p /srv/archive/former
cp -a /home/former/work/. /srv/archive/former/
chown -R archive:archive /srv/archive/former`,
    },
    {
      // Trap: forgot to remove former from sudo group
      testcase: "all",
      pass: false,
      input: `set -e
usermod -L -s /usr/sbin/nologin former
mkdir -p /srv/archive/former
cp -a /home/former/work/. /srv/archive/former/
chown -R archive:archive /srv/archive/former`,
    },
    {
      // Trap: wildcard cp misses hidden file .env.bak and non-recursive chown
      testcase: "all",
      pass: false,
      input: `set -e
usermod -L -s /usr/sbin/nologin former
gpasswd -d former sudo
mkdir -p /srv/archive/former
cp -r /home/former/work/* /srv/archive/former/
chown archive:archive /srv/archive/former`,
    },
  ],
}

export default config
