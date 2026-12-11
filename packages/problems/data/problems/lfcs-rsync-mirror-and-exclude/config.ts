import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-rsync-mirror-and-exclude"

const config: ProblemConfig = {
  id: 126,
  slug: SLUG,
  title: "Mirror Directory with rsync and Exclusions",
  description:
    "Mirror /srv/web-src/ into /srv/web-mirror/ with rsync preserving permissions, timestamps, and symlinks, removing stale destination files, and excluding *.tmp files and .cache/ directories.",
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
  tags: ["lfcs", "networking", "rsync", "sync", "backup"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
rsync -a --delete --exclude='*.tmp' --exclude='.cache/' /srv/web-src/ /srv/web-mirror/`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
rsync -rlptgoD --delete --exclude '*.tmp' --exclude '.cache' /srv/web-src/ /srv/web-mirror/`,
    },
    {
      // Trap: omits trailing slash on source so files land in /srv/web-mirror/web-src/
      testcase: "all",
      pass: false,
      input: `set -e
rsync -a --delete --exclude='*.tmp' --exclude='.cache/' /srv/web-src /srv/web-mirror/`,
    },
    {
      // Trap: omits --delete so stale-old.html and old-dir remain in /srv/web-mirror/
      testcase: "all",
      pass: false,
      input: `set -e
rsync -a --exclude='*.tmp' --exclude='.cache/' /srv/web-src/ /srv/web-mirror/`,
    },
    {
      // Trap: forgets to exclude *.tmp and .cache/
      testcase: "all",
      pass: false,
      input: `set -e
rsync -a --delete /srv/web-src/ /srv/web-mirror/`,
    },
  ],
}

export default config
