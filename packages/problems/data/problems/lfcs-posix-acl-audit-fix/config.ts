import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-posix-acl-audit-fix"

const config: ProblemConfig = {
  id: 97,
  slug: SLUG,
  title: "Audit and Fix Broken POSIX ACLs",
  description:
    "Audit overly broad POSIX ACLs on /srv/reports, remove world access and stale user entries, and configure recursive access and default ACLs for auditor (r-x) and finance (rwx).",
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
  tags: ["lfcs", "acl", "permissions", "users", "groups", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
setfacl -R -b /srv/reports
chmod -R o-rwx /srv/reports
setfacl -R -m u:auditor:r-x,g:finance:rwx,o::--- /srv/reports
find /srv/reports -type d -exec setfacl -d -m u:auditor:r-x,g:finance:rwx,o::--- {} +`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
setfacl -R -x u:staleuser /srv/reports
find /srv/reports -type d -exec setfacl -k {} +
chmod -R o-rwx /srv/reports
setfacl -R -m u:auditor:rx,g:finance:rwx /srv/reports
find /srv/reports -type d -exec setfacl -m d:u:auditor:rx,d:g:finance:rwx,d:o::--- {} +`,
    },
    {
      // Trap: applied ACLs only to /srv/reports without -R (existing subdirs and files remain broken)
      testcase: "all",
      pass: false,
      input: `set -e
setfacl -b /srv/reports
chmod o-rwx /srv/reports
setfacl -m u:auditor:r-x,g:finance:rwx,o::--- /srv/reports
setfacl -d -m u:auditor:r-x,g:finance:rwx,o::--- /srv/reports`,
    },
    {
      // Trap: forgot to remove staleuser ACL entry and other permissions
      testcase: "all",
      pass: false,
      input: `set -e
setfacl -R -m u:auditor:r-x,g:finance:rwx /srv/reports
find /srv/reports -type d -exec setfacl -d -m u:auditor:r-x,g:finance:rwx {} +`,
    },
    {
      // Trap: fixed access ACLs recursively but forgot default ACLs (-d)
      testcase: "all",
      pass: false,
      input: `set -e
setfacl -R -b /srv/reports
chmod -R o-rwx /srv/reports
setfacl -R -m u:auditor:r-x,g:finance:rwx,o::--- /srv/reports`,
    },
  ],
}

export default config
