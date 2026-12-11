import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-dpkg-package-audit"

const config: ProblemConfig = {
  id: 114,
  slug: SLUG,
  title: "Install a Local .deb Package and Audit with dpkg",
  description:
    "Install the pre-staged /srv/packages/ops-diag_1.2.0_all.deb package with dpkg -i, verify its binary runs, and write package ownership, version, and installed file audit data to /srv/ops/pkg-audit.txt.",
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
  tags: ["lfcs", "dpkg", "packages", "audit", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
dpkg -i /srv/packages/ops-diag_1.2.0_all.deb
/usr/local/bin/ops-diag
jq_pkg=$(dpkg -S /usr/bin/jq | cut -d: -f1)
ops_ver=$(dpkg-query -W -f='\${Version}\n' ops-diag)
mkdir -p /srv/ops
{
  printf 'JQ_PKG=%s\n' "$jq_pkg"
  printf 'OPS_DIAG_VERSION=%s\n' "$ops_ver"
  dpkg -L ops-diag | while IFS= read -r p; do [ -f "$p" ] && printf '%s\n' "$p"; done | sort
} > /srv/ops/pkg-audit.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
dpkg --install /srv/packages/ops-diag_1.2.0_all.deb
jq_pkg=$(dpkg-query -S /usr/bin/jq | awk -F: '{print $1}')
ops_ver=$(dpkg -s ops-diag | awk '/^Version:/ {print $2}')
{
  echo "JQ_PKG=$jq_pkg"
  echo "OPS_DIAG_VERSION=$ops_ver"
  dpkg -L ops-diag
} > /srv/ops/pkg-audit.txt`,
    },
    {
      // Trap: extracted .deb with dpkg-deb -x instead of installing via dpkg -i (package not registered in dpkg DB)
      testcase: "all",
      pass: false,
      input: `set -e
dpkg-deb -x /srv/packages/ops-diag_1.2.0_all.deb /
cat <<'EOF' > /srv/ops/pkg-audit.txt
JQ_PKG=jq
OPS_DIAG_VERSION=1.2.0
/etc/ops-diag.conf
/usr/local/bin/ops-diag
EOF`,
    },
    {
      // Trap: installed ops-diag, but forgot to list the installed files in pkg-audit.txt
      testcase: "all",
      pass: false,
      input: `set -e
dpkg -i /srv/packages/ops-diag_1.2.0_all.deb
cat <<'EOF' > /srv/ops/pkg-audit.txt
JQ_PKG=jq
OPS_DIAG_VERSION=1.2.0
EOF`,
    },
    {
      // Trap: installed ops-diag, but wrote wrong JQ_PKG value (included full path from dpkg -S without stripping)
      testcase: "all",
      pass: false,
      input: `set -e
dpkg -i /srv/packages/ops-diag_1.2.0_all.deb
{
  printf 'JQ_PKG=%s\n' "$(dpkg -S /usr/bin/jq)"
  printf 'OPS_DIAG_VERSION=%s\n' "$(dpkg-query -W -f='\${Version}\n' ops-diag)"
  dpkg -L ops-diag
} > /srv/ops/pkg-audit.txt`,
    },
  ],
}

export default config
