import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-fstab-authoring"

const config: ProblemConfig = {
  id: 131,
  slug: SLUG,
  title: "Author and Validate /etc/fstab Entries",
  description:
    "Repair a broken /srv/archive mount entry in /etc/fstab, add three persistent entries for /srv/data (ext4), /var/uploads (xfs), and /run/app-cache (tmpfs), create all mountpoint directories, and validate cleanly with findmnt --verify.",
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
  tags: ["lfcs", "storage", "fstab", "findmnt", "mounts", "filesystems"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      // Pass 1: Clean full /etc/fstab rewrite + create all mountpoints
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/archive /srv/data /var/uploads /run/app-cache
cat <<'EOF' > /etc/fstab
# /etc/fstab: static file system information.
# <file system> <mount point> <type> <options> <dump> <pass>
UUID=99999999-8888-7777-6666-555555555555 /srv/archive ext4 defaults,noatime 0 2
UUID=11111111-2222-3333-4444-555555555555 /srv/data ext4 defaults,noatime 0 2
UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee /var/uploads xfs defaults,nodev,nosuid,noexec 0 2
tmpfs /run/app-cache tmpfs size=128m,mode=0755,noexec,nosuid 0 0
EOF`,
    },
    {
      // Pass 2: In-place sed fix + append with reordered mount options
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/archive /srv/data /var/uploads /run/app-cache
sed -i 's|defaults,noatme$|noatime,defaults 0 2|' /etc/fstab
cat <<'EOF' >> /etc/fstab
UUID=11111111-2222-3333-4444-555555555555  /srv/data       ext4   noatime,defaults                  0  2
UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee  /var/uploads    xfs    defaults,noexec,nosuid,nodev      0  2
tmpfs                                      /run/app-cache  tmpfs  mode=0755,noexec,nosuid,size=128m 0  0
EOF`,
    },
    {
      // Trap 1: Appends new entries and creates dirs, but leaves broken /srv/archive entry unfixed
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/archive /srv/data /var/uploads /run/app-cache
cat <<'EOF' >> /etc/fstab
UUID=11111111-2222-3333-4444-555555555555 /srv/data ext4 defaults,noatime 0 2
UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee /var/uploads xfs defaults,nodev,nosuid,noexec 0 2
tmpfs /run/app-cache tmpfs size=128m,mode=0755,noexec,nosuid 0 0
EOF`,
    },
    {
      // Trap 2: Fixes /etc/fstab completely, but forgets to create the mountpoint directories
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/fstab
# /etc/fstab: static file system information.
UUID=99999999-8888-7777-6666-555555555555 /srv/archive ext4 defaults,noatime 0 2
UUID=11111111-2222-3333-4444-555555555555 /srv/data ext4 defaults,noatime 0 2
UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee /var/uploads xfs defaults,nodev,nosuid,noexec 0 2
tmpfs /run/app-cache tmpfs size=128m,mode=0755,noexec,nosuid 0 0
EOF`,
    },
    {
      // Trap 3: Wrong fsck pass field on tmpfs (2 instead of 0) and missing noexec on /var/uploads
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/archive /srv/data /var/uploads /run/app-cache
cat <<'EOF' > /etc/fstab
UUID=99999999-8888-7777-6666-555555555555 /srv/archive ext4 defaults,noatime 0 2
UUID=11111111-2222-3333-4444-555555555555 /srv/data ext4 defaults,noatime 0 2
UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee /var/uploads xfs defaults,nodev,nosuid 0 2
tmpfs /run/app-cache tmpfs size=128m,mode=0755,noexec,nosuid 0 2
EOF`,
    },
  ],
}

export default config
