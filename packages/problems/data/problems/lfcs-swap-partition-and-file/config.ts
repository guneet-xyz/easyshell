import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-swap-partition-and-file"

const config: ProblemConfig = {
  id: 155,
  slug: SLUG,
  title: "Configure Swap Partition, Swapfile, Priorities, and vm.swappiness",
  description:
    "Create and activate a 128 MiB swap partition (/dev/vdc1, priority 10) and a 64 MiB swapfile (/swapfile, mode 0600, priority 5), persist both in /etc/fstab, and configure vm.swappiness=20 both persistently in /etc/sysctl.d/99-swap.conf and live in /proc/sys/vm/swappiness.",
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
  tags: ["lfcs", "storage", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
parted -s /dev/vdc mklabel gpt mkpart swap linux-swap 1MiB 129MiB
partprobe /dev/vdc 2>/dev/null || true
mkswap /dev/vdc1
dd if=/dev/zero of=/swapfile bs=1M count=64 status=none
chmod 0600 /swapfile
mkswap /swapfile
SWAP_UUID=$(blkid -s UUID -o value /dev/vdc1)
printf 'UUID=%s none swap sw,pri=10 0 0\n' "$SWAP_UUID" >> /etc/fstab
printf '/swapfile none swap sw,pri=5 0 0\n' >> /etc/fstab
swapon -a
printf 'vm.swappiness = 20\n' > /etc/sysctl.d/99-swap.conf
sysctl -p /etc/sysctl.d/99-swap.conf >/dev/null`,
    },
    {
      // Trap: activated swap without priorities and wrote sysctl file without applying live
      testcase: "all",
      pass: false,
      input: `set -e
parted -s /dev/vdc mklabel gpt mkpart swap linux-swap 1MiB 129MiB
partprobe /dev/vdc 2>/dev/null || true
mkswap /dev/vdc1
dd if=/dev/zero of=/swapfile bs=1M count=64 status=none
chmod 0600 /swapfile
mkswap /swapfile
printf '/dev/vdc1 none swap sw 0 0\n' >> /etc/fstab
printf '/swapfile none swap sw 0 0\n' >> /etc/fstab
swapon -a
printf 'vm.swappiness = 20\n' > /etc/sysctl.d/99-swap.conf`,
    },
  ],
}

export default config
