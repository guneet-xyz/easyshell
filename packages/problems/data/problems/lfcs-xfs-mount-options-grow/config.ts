import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-xfs-mount-options-grow"

const config: ProblemConfig = {
  id: 151,
  slug: SLUG,
  title: "Create Hardened XFS Mount and Grow Partition & Filesystem Online",
  description:
    "Set up a locked-down volume for logs, then expand it to fill the disk while it's in use.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 384,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
    extra_disks: [{ size_mb: 512 }],
  },
  tags: ["lfcs", "storage", "security", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
parted -s /dev/vdc mklabel gpt mkpart primary xfs 1MiB 321MiB
partprobe /dev/vdc 2>/dev/null || true
mkfs.xfs -f -L logs /dev/vdc1
mkdir -p /mnt/logs
UUID=$(blkid -s UUID -o value /dev/vdc1)
printf 'UUID=%s /mnt/logs xfs defaults,noexec,nodev,nosuid 0 0\n' "$UUID" >> /etc/fstab
mount -a
growpart /dev/vdc 1
xfs_growfs /mnt/logs`,
    },
    {
      // Trap: created 320 MiB XFS, mounted with hardened options, and grew the partition, but forgot xfs_growfs
      testcase: "all",
      pass: false,
      input: `set -e
parted -s /dev/vdc mklabel gpt mkpart primary xfs 1MiB 321MiB
partprobe /dev/vdc 2>/dev/null || true
mkfs.xfs -f -L logs /dev/vdc1
mkdir -p /mnt/logs
UUID=$(blkid -s UUID -o value /dev/vdc1)
printf 'UUID=%s /mnt/logs xfs defaults,noexec,nodev,nosuid 0 0\n' "$UUID" >> /etc/fstab
mount -a
growpart /dev/vdc 1`,
    },
  ],
}

export default config
