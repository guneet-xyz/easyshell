import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-hard-and-soft-links"

const config: ProblemConfig = {
  id: 101,
  slug: SLUG,
  title: "Hard and Soft Links",
  description:
    "Create a hard link, configure a release symlink, prune broken symlinks safely, and record the shared inode number.",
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
  tags: ["lfcs", "links", "inodes", "filesystem", "essential-commands"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
ln /srv/links/app.bin /srv/links/release.hard
ln -s /srv/links/releases/v2 /srv/links/current
find /srv/links/broken -xtype l -delete
stat -c '%i' /srv/links/app.bin > /srv/links/inode.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
ln -f /srv/links/app.bin /srv/links/release.hard
ln -sfn releases/v2 /srv/links/current
find -L /srv/links/broken -type l -exec rm -f {} +
ls -i /srv/links/release.hard | awk '{print $1}' > /srv/links/inode.txt`,
    },
    {
      // Trap: created a symlink instead of a hard link for release.hard
      testcase: "all",
      pass: false,
      input: `set -e
ln -s /srv/links/app.bin /srv/links/release.hard
ln -s /srv/links/releases/v2 /srv/links/current
find /srv/links/broken -xtype l -delete
stat -c '%i' /srv/links/app.bin > /srv/links/inode.txt`,
    },
    {
      // Trap: wiped everything under /srv/links/broken/ including valid symlink and regular file
      testcase: "all",
      pass: false,
      input: `set -e
ln /srv/links/app.bin /srv/links/release.hard
ln -s /srv/links/releases/v2 /srv/links/current
rm -rf /srv/links/broken/*
stat -c '%i' /srv/links/app.bin > /srv/links/inode.txt`,
    },
    {
      // Trap: copied app.bin instead of hard-linking (different inode) and wrote symlink target wrong
      testcase: "all",
      pass: false,
      input: `set -e
cp /srv/links/app.bin /srv/links/release.hard
ln -s /srv/links/releases/v1 /srv/links/current
find /srv/links/broken -xtype l -delete
stat -c '%i' /srv/links/app.bin > /srv/links/inode.txt`,
    },
  ],
}

export default config
