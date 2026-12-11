import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-git-branch-and-merge-fix"

const config: ProblemConfig = {
  id: 104,
  slug: SLUG,
  title: "Git Branch Merge Conflict & Release Tag",
  description:
    "Resolve active Git merge conflicts in /srv/repo keeping both features, complete the merge commit on main, and create annotated tag v1.0.0.",
  difficulty: "medium",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "git", "merge", "branches", "tags", "essential-commands"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cd /srv/repo
cat <<'EOF' > config.env
APP_NAME=inventory
LOG_LEVEL=info
CACHE_TTL=300
METRICS_ENABLED=true
EOF
cat <<'EOF' > app.sh
#!/usr/bin/env bash
set -euo pipefail
echo "Starting inventory service"
echo "Cache layer initialized"
echo "Metrics exporter enabled"
EOF
chmod +x app.sh
git add config.env app.sh
git commit --no-edit
git tag -a v1.0.0 -m "Release v1.0.0"`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cd /srv/repo
git merge --abort
git merge feature/metrics || true
cat <<'EOF' > config.env
APP_NAME=inventory
LOG_LEVEL=info
METRICS_ENABLED=true
CACHE_TTL=300
EOF
cat <<'EOF' > app.sh
#!/usr/bin/env bash
set -euo pipefail
echo "Starting inventory service"
echo "Metrics exporter enabled"
echo "Cache layer initialized"
EOF
git add config.env app.sh
git commit -m "Merge branch 'feature/metrics' into main"
git tag -a v1.0.0 -m "Tagging v1.0.0"`,
    },
    {
      // Trap: created a lightweight tag instead of an annotated tag (-a)
      testcase: "all",
      pass: false,
      input: `set -e
cd /srv/repo
cat <<'EOF' > config.env
APP_NAME=inventory
LOG_LEVEL=info
CACHE_TTL=300
METRICS_ENABLED=true
EOF
cat <<'EOF' > app.sh
#!/usr/bin/env bash
set -euo pipefail
echo "Starting inventory service"
echo "Cache layer initialized"
echo "Metrics exporter enabled"
EOF
git add config.env app.sh
git commit --no-edit
git tag v1.0.0`,
    },
    {
      // Trap: resolved conflict using --ours (dropped feature/metrics changes)
      testcase: "all",
      pass: false,
      input: `set -e
cd /srv/repo
git checkout --ours config.env app.sh
git add config.env app.sh
git commit --no-edit
git tag -a v1.0.0 -m "Release v1.0.0"`,
    },
    {
      // Trap: staged and committed files with conflict markers left intact
      testcase: "all",
      pass: false,
      input: `set -e
cd /srv/repo
git add config.env app.sh
git commit --no-edit
git tag -a v1.0.0 -m "Release v1.0.0"`,
    },
  ],
}

export default config
