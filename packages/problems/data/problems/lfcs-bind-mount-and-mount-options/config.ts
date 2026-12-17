import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-bind-mount-and-mount-options"

const config: ProblemConfig = {
  id: 157,
  slug: SLUG,
  title: "Configure Hardened ext4 Mount and Persistent Read-Only Bind Mount",
  description:
    "Format /dev/vdc as ext4 and mount it persistently at /srv/storage with noatime,nodev. Create /srv/storage/exports and expose it at /var/www/public via a persistent read-only bind mount (bind,ro) in /etc/fstab so writes to /var/www/public fail with EROFS while writes to /srv/storage/exports appear immediately in /var/www/public.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
    extra_disks: [{ size_mb: 256 }],
  },
  tags: ["lfcs", "storage", "security", "files"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkfs.ext4 -F /dev/vdc
mkdir -p /srv/storage /var/www/public
UUID=$(blkid -s UUID -o value /dev/vdc)
printf 'UUID=%s /srv/storage ext4 defaults,noatime,nodev 0 2\n' "$UUID" >> /etc/fstab
mount /srv/storage
mkdir -p /srv/storage/exports
printf '/srv/storage/exports /var/www/public none bind,ro 0 0\n' >> /etc/fstab
mount -a`,
    },
    {
      // Trap: configured bind mount without 'ro' option, leaving /var/www/public writable
      testcase: "all",
      pass: false,
      input: `set -e
mkfs.ext4 -F /dev/vdc
mkdir -p /srv/storage /var/www/public
UUID=$(blkid -s UUID -o value /dev/vdc)
printf 'UUID=%s /srv/storage ext4 defaults,noatime,nodev 0 2\n' "$UUID" >> /etc/fstab
mount /srv/storage
mkdir -p /srv/storage/exports
printf '/srv/storage/exports /var/www/public none bind 0 0\n' >> /etc/fstab
mount -a`,
    },
  ],
}

export default config
