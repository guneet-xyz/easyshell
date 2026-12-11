import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-tar-preserve-acls-and-perms"

const config: ProblemConfig = {
  id: 106,
  slug: SLUG,
  title: "Archive & Restore with ACLs and Permissions",
  description:
    "Archive /srv/project into /srv/backups/project.tar.gz preserving ownership, SGID permissions, and POSIX ACLs, then restore cleanly into /srv/restored/project.",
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
  tags: ["lfcs", "tar", "acl", "permissions", "backup", "essential-commands"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/backups /srv/restored
tar --acls --xattrs -cpzf /srv/backups/project.tar.gz -C /srv project
tar --acls --xattrs -xpzf /srv/backups/project.tar.gz -C /srv/restored`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/backups /srv/restored/project
tar --acls --xattrs -cpzf /srv/backups/project.tar.gz -C /srv/project .
tar --acls --xattrs -xpzf /srv/backups/project.tar.gz -C /srv/restored/project`,
    },
    {
      // Trap: forgot --acls when creating and extracting the archive (loses auditor ACL)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/backups /srv/restored
tar -cpzf /srv/backups/project.tar.gz -C /srv project
tar -xpzf /srv/backups/project.tar.gz -C /srv/restored`,
    },
    {
      // Trap: preserved ACLs in archive, but forgot --acls on extraction
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/backups /srv/restored
tar --acls --xattrs -cpzf /srv/backups/project.tar.gz -C /srv project
tar -xpzf /srv/backups/project.tar.gz -C /srv/restored`,
    },
    {
      // Trap: plain cp -r to /srv/restored/project and tar without --acls (loses SGID, ownership, and ACLs)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/backups /srv/restored
tar -czf /srv/backups/project.tar.gz -C /srv project
cp -r /srv/project /srv/restored/project`,
    },
  ],
}

export default config
