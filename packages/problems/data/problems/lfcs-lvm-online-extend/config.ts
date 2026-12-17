import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-lvm-online-extend"

const config: ProblemConfig = {
  id: 153,
  slug: SLUG,
  title: "Extend an LVM Volume Group and Grow an ext4 Logical Volume Online",
  description:
    "An existing 128 MiB LVM logical volume (vg_store/lv_media on /dev/vdc) mounted at /srv/media is running low on space and contains critical data (/srv/media/keep.txt). Initialize the newly attached /dev/vdd disk, extend vg_store, and grow lv_media and its ext4 filesystem online to at least 300 MiB without unmounting or losing data.",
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
  tags: ["lfcs", "storage", "operations", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
pvcreate /dev/vdd
vgextend vg_store /dev/vdd
lvextend -r -L +200M /dev/vg_store/lv_media`,
    },
    {
      // Trap: extended PV, VG, and LV, but forgot -r / resize2fs so ext4 filesystem stays at 128 MiB
      testcase: "all",
      pass: false,
      input: `set -e
pvcreate /dev/vdd
vgextend vg_store /dev/vdd
lvextend -L +200M /dev/vg_store/lv_media`,
    },
  ],
}

export default config
