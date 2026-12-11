import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-sticky-bit-dropzone"

const config: ProblemConfig = {
  id: 95,
  slug: SLUG,
  title: "Sticky Bit Shared Dropzone",
  description:
    "Configure the staff group, users sara and tom, and a sticky-bit shared dropzone at /srv/dropzone owned by root:staff with mode 1770.",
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
  tags: ["lfcs", "users", "groups", "permissions", "sticky-bit"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd -f staff
useradd -m -s /bin/bash -G staff sara
useradd -m -s /bin/bash -G staff tom
mkdir -p /srv/dropzone
chown root:staff /srv/dropzone
chmod 1770 /srv/dropzone`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
getent group staff >/dev/null || groupadd staff
useradd -m -s /bin/bash sara
useradd -m -s /bin/bash tom
usermod -aG staff sara
usermod -aG staff tom
install -d -o root -g staff -m 1770 /srv/dropzone`,
    },
    {
      // Trap: missing sticky bit (0770 instead of 1770) allows users to delete each other's files
      testcase: "all",
      pass: false,
      input: `set -e
groupadd -f staff
useradd -m -s /bin/bash -G staff sara
useradd -m -s /bin/bash -G staff tom
mkdir -p /srv/dropzone
chown root:staff /srv/dropzone
chmod 0770 /srv/dropzone`,
    },
    {
      // Trap: SGID (2770) set instead of sticky bit (1770)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd -f staff
useradd -m -s /bin/bash -G staff sara
useradd -m -s /bin/bash -G staff tom
mkdir -p /srv/dropzone
chown root:staff /srv/dropzone
chmod 2770 /srv/dropzone`,
    },
    {
      // Trap: world-writable 1777 instead of restricted 1770
      testcase: "all",
      pass: false,
      input: `set -e
groupadd -f staff
useradd -m -s /bin/bash -G staff sara
useradd -m -s /bin/bash -G staff tom
mkdir -p /srv/dropzone
chown root:staff /srv/dropzone
chmod 1777 /srv/dropzone`,
    },
  ],
}

export default config
