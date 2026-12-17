import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-partition-ext4-fstab"

const config: ProblemConfig = {
  id: 150,
  slug: SLUG,
  title: "Partition a Block Device, Format ext4, and Persist in /etc/fstab",
  description:
    "Create a GPT partition table and a ~200 MiB primary partition (/dev/vdc1) on the blank block device /dev/vdc, format it as ext4 with filesystem label 'appdata', and mount it persistently at /mnt/appdata via UUID= or LABEL= in /etc/fstab.",
  difficulty: "easy",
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
  tags: ["lfcs", "storage", "operations", "files"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
parted -s /dev/vdc mklabel gpt mkpart primary ext4 1MiB 201MiB
partprobe /dev/vdc 2>/dev/null || true
mkfs.ext4 -F -L appdata /dev/vdc1
mkdir -p /mnt/appdata
UUID=$(blkid -s UUID -o value /dev/vdc1)
printf 'UUID=%s /mnt/appdata ext4 defaults 0 2\n' "$UUID" >> /etc/fstab
mount -a`,
    },
    {
      // Trap: partitioned, formatted, and mounted, but used raw /dev/vdc1 in /etc/fstab instead of UUID= or LABEL=
      testcase: "all",
      pass: false,
      input: `set -e
parted -s /dev/vdc mklabel gpt mkpart primary ext4 1MiB 201MiB
partprobe /dev/vdc 2>/dev/null || true
mkfs.ext4 -F -L appdata /dev/vdc1
mkdir -p /mnt/appdata
printf '/dev/vdc1 /mnt/appdata ext4 defaults 0 2\n' >> /etc/fstab
mount -a`,
    },
  ],
}

export default config
