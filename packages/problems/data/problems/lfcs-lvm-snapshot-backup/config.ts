import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-lvm-snapshot-backup"

const config: ProblemConfig = {
  id: 154,
  slug: SLUG,
  title: "Create an LVM Snapshot for Consistent Backup and Clean Up",
  description:
    "Back up a live database volume from a frozen copy, then remove that copy.",
  difficulty: "hard",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 384,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
    extra_disks: [{ size_mb: 256 }, { size_mb: 256 }],
  },
  tags: ["lfcs", "storage", "archives", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
lvcreate -s -L 64M -n lv_pg_snap /dev/vg_db/lv_pg
mkdir -p /mnt/pgdata-snap /var/backups
mount -o ro /dev/vg_db/lv_pg_snap /mnt/pgdata-snap
tar -czf /var/backups/pgdata-snap.tar.gz -C /mnt/pgdata-snap .
umount /mnt/pgdata-snap
lvremove -f /dev/vg_db/lv_pg_snap`,
    },
    {
      // Trap: archived /var/lib/pgdata directly without ever creating an LVM snapshot
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /var/backups
tar -czf /var/backups/pgdata-snap.tar.gz -C /var/lib/pgdata .`,
    },
  ],
}

export default config
