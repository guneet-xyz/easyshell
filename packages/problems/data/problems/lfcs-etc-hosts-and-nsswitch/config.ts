import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-etc-hosts-and-nsswitch"

const config: ProblemConfig = {
  id: 119,
  slug: SLUG,
  title: "Configure /etc/hosts and /etc/nsswitch.conf",
  description:
    "Add static internal host mappings in /etc/hosts, replace a stale api.internal entry, and configure /etc/nsswitch.conf so local files resolve before DNS.",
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
  tags: ["lfcs", "networking", "dns", "hosts", "nsswitch"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
grep -v 'api\\.internal' /etc/hosts > /tmp/hosts.clean
cat <<'EOF' >> /tmp/hosts.clean
10.20.30.10 db.internal db
10.20.30.20 cache.internal cache
127.0.0.1 api.internal
EOF
cat /tmp/hosts.clean > /etc/hosts
rm -f /tmp/hosts.clean
sed -i 's/^hosts:.*/hosts:          files dns/' /etc/nsswitch.conf`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
awk '!/198\\.51\\.100\\.99/ && !/api\\.internal/' /etc/hosts > /tmp/hosts.new
printf '10.20.30.10\\tdb.internal db\\n10.20.30.20\\tcache.internal cache\\n127.0.0.1\\tapi.internal\\n' >> /tmp/hosts.new
cp /tmp/hosts.new /etc/hosts
rm -f /tmp/hosts.new
awk '/^hosts:/ { print "hosts: files dns"; next } { print }' /etc/nsswitch.conf > /tmp/nsswitch.new
mv /tmp/nsswitch.new /etc/nsswitch.conf`,
    },
    {
      // Trap: fixes /etc/hosts but leaves dns before files in /etc/nsswitch.conf
      testcase: "all",
      pass: false,
      input: `set -e
grep -v 'api\\.internal' /etc/hosts > /tmp/hosts.clean
cat <<'EOF' >> /tmp/hosts.clean
10.20.30.10 db.internal db
10.20.30.20 cache.internal cache
127.0.0.1 api.internal
EOF
cat /tmp/hosts.clean > /etc/hosts
rm -f /tmp/hosts.clean`,
    },
    {
      // Trap: appends 127.0.0.1 api.internal without removing stale 198.51.100.99 entry
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' >> /etc/hosts
10.20.30.10 db.internal db
10.20.30.20 cache.internal cache
127.0.0.1 api.internal
EOF
sed -i 's/^hosts:.*/hosts:          files dns/' /etc/nsswitch.conf`,
    },
    {
      // Trap: omits short aliases db and cache
      testcase: "all",
      pass: false,
      input: `set -e
grep -v 'api\\.internal' /etc/hosts > /tmp/hosts.clean
cat <<'EOF' >> /tmp/hosts.clean
10.20.30.10 db.internal
10.20.30.20 cache.internal
127.0.0.1 api.internal
EOF
cat /tmp/hosts.clean > /etc/hosts
rm -f /tmp/hosts.clean
sed -i 's/^hosts:.*/hosts:          files dns/' /etc/nsswitch.conf`,
    },
  ],
}

export default config
