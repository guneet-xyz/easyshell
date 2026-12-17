import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-fstab-and-ext4-repair"

const config: ProblemConfig = {
  id: 156,
  slug: SLUG,
  title: "Diagnose and Repair Broken /etc/fstab and Dirty ext4 Filesystem",
  description:
    "An existing archive volume on /dev/vdc failed to mount: its /etc/fstab entry has a wrong UUID and invalid mount options, its /mnt/archive mountpoint is missing, and its ext4 filesystem is flagged with errors. Diagnose with findmnt --verify, blkid, and dumpe2fs, repair the ext4 filesystem with e2fsck -fy, fix /etc/fstab, mount cleanly at /mnt/archive, and confirm /mnt/archive/manifest.json is intact.",
  difficulty: "hard",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 384,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
    extra_disks: [{ size_mb: 256 }],
  },
  tags: ["lfcs", "storage", "troubleshooting", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
rc=0
e2fsck -fy /dev/vdc || rc=$?
[ "$rc" -le 1 ]
mkdir -p /mnt/archive
REAL_UUID=$(blkid -s UUID -o value /dev/vdc)
sed -i "\\|[[:space:]]/mnt/archive[[:space:]]|d" /etc/fstab
printf 'UUID=%s /mnt/archive ext4 defaults,noatime 0 2\n' "$REAL_UUID" >> /etc/fstab
mount -a`,
    },
    {
      // Trap: fixed /etc/fstab and mounted /dev/vdc at /mnt/archive, but forgot to run e2fsck so ext4 stays "clean with errors"
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /mnt/archive
REAL_UUID=$(blkid -s UUID -o value /dev/vdc)
sed -i "\\|[[:space:]]/mnt/archive[[:space:]]|d" /etc/fstab
printf 'UUID=%s /mnt/archive ext4 defaults,noatime 0 2\n' "$REAL_UUID" >> /etc/fstab
mount -a`,
    },
  ],
}

export default config
