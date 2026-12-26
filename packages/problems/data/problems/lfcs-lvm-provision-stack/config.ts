import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-lvm-provision-stack"

const config: ProblemConfig = {
  id: 152,
  slug: SLUG,
  title:
    "Provision an LVM Storage Stack (PV, VG, LV) with Persistent ext4 Mount",
  description:
    "Pool two disks into one volume for app data that stays mounted after a reboot.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
    extra_disks: [{ size_mb: 256 }, { size_mb: 256 }],
  },
  tags: ["lfcs", "storage", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
pvcreate /dev/vdc /dev/vdd
vgcreate vg_data /dev/vdc /dev/vdd
lvcreate -L 300M -n lv_app vg_data
mkfs.ext4 -F /dev/vg_data/lv_app
mkdir -p /srv/app-data
printf '/dev/vg_data/lv_app /srv/app-data ext4 defaults 0 2\n' >> /etc/fstab
mount -a`,
    },
    {
      // Trap: builds full LVM stack and mounts manually, but forgets /etc/fstab persistence
      testcase: "all",
      pass: false,
      input: `set -e
pvcreate /dev/vdc /dev/vdd
vgcreate vg_data /dev/vdc /dev/vdd
lvcreate -L 300M -n lv_app vg_data
mkfs.ext4 -F /dev/vg_data/lv_app
mkdir -p /srv/app-data
mount /dev/vg_data/lv_app /srv/app-data`,
    },
  ],
}

export default config
