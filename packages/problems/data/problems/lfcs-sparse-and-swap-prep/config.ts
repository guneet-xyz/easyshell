import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-sparse-and-swap-prep"

const config: ProblemConfig = {
  id: 133,
  slug: SLUG,
  title: "Prepare Swapfile & Sparse Disk Image",
  description:
    "Create a non-sparse 64 MiB swapfile at /srv/swap/app.swap with 0600 permissions, format it with mkswap, register it persistently in /etc/fstab, and provision a 512 MiB sparse disk image at /srv/images/disk.img.",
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
  tags: ["lfcs", "storage", "swap", "mkswap", "sparse", "truncate", "fstab"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      // Pass 1: dd + chmod 0600 + mkswap + fstab + truncate -s 512M
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/swap /srv/images
dd if=/dev/zero of=/srv/swap/app.swap bs=1M count=64 status=none
chmod 0600 /srv/swap/app.swap
mkswap /srv/swap/app.swap >/dev/null
echo '/srv/swap/app.swap none swap sw 0 0' >> /etc/fstab
truncate -s 512M /srv/images/disk.img`,
    },
    {
      // Pass 2: fallocate + chmod 600 + mkswap + fstab + dd sparse seek
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/swap /srv/images
fallocate -l 64M /srv/swap/app.swap
chmod 600 /srv/swap/app.swap
mkswap /srv/swap/app.swap >/dev/null
printf '/srv/swap/app.swap\tnone\tswap\tsw\t0\t0\n' >> /etc/fstab
dd if=/dev/zero of=/srv/images/disk.img bs=1M count=0 seek=512 status=none`,
    },
    {
      // Trap 1: Creates a SPARSE swapfile using truncate -s 64M (holes are rejected by Linux swap)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/swap /srv/images
truncate -s 64M /srv/swap/app.swap
chmod 0600 /srv/swap/app.swap
mkswap /srv/swap/app.swap >/dev/null
echo '/srv/swap/app.swap none swap sw 0 0' >> /etc/fstab
truncate -s 512M /srv/images/disk.img`,
    },
    {
      // Trap 2: Insecure permissions (0644) and forgot mkswap
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/swap /srv/images
dd if=/dev/zero of=/srv/swap/app.swap bs=1M count=64 status=none
chmod 0644 /srv/swap/app.swap
echo '/srv/swap/app.swap none swap sw 0 0' >> /etc/fstab
truncate -s 512M /srv/images/disk.img`,
    },
    {
      // Trap 3: Allocates real blocks in /srv/images/disk.img instead of keeping it sparse (blocks > 0)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/swap /srv/images
dd if=/dev/zero of=/srv/swap/app.swap bs=1M count=64 status=none
chmod 0600 /srv/swap/app.swap
mkswap /srv/swap/app.swap >/dev/null
echo '/srv/swap/app.swap none swap sw 0 0' >> /etc/fstab
dd if=/dev/zero of=/srv/images/disk.img bs=1M count=1 seek=511 status=none`,
    },
  ],
}

export default config
