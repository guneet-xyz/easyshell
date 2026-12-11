import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-vim-config-surgery"

const config: ProblemConfig = {
  id: 103,
  slug: SLUG,
  title: "Config File Surgery",
  description:
    "Back up a messy /etc/app/service.conf, strip comments and duplicate keys, update service settings, and remove the deprecated [legacy] section.",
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
  tags: ["lfcs", "vim", "sed", "config", "text-editing", "essential-commands"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cp /etc/app/service.conf /etc/app/service.conf.bak
cat <<'EOF' > /etc/app/service.conf
[service]
name = orders-api
port = 8443
host = 0.0.0.0
log_level = warn
tls_enabled = true
workers = 4
EOF`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cp -p /etc/app/service.conf /etc/app/service.conf.bak
sed -i '/^#/d; /^[[:space:]]*$/d; /^\\[legacy\\]/,$d' /etc/app/service.conf
sed -i 's/^port = 3000$/port = 8443/; s/^log_level = debug$/log_level = warn/; s/^tls_enabled = false$/tls_enabled = true/' /etc/app/service.conf
awk '!seen[$0]++' /etc/app/service.conf > /tmp/service.conf.clean
mv /tmp/service.conf.clean /etc/app/service.conf`,
    },
    {
      // Trap: edited file first, then copied the already-edited file as .bak
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/app/service.conf
[service]
name = orders-api
port = 8443
host = 0.0.0.0
log_level = warn
tls_enabled = true
workers = 4
EOF
cp /etc/app/service.conf /etc/app/service.conf.bak`,
    },
    {
      // Trap: updated values but forgot to deduplicate port/log_level and left [legacy] section
      testcase: "all",
      pass: false,
      input: `set -e
cp /etc/app/service.conf /etc/app/service.conf.bak
sed -i '/^#/d; /^[[:space:]]*$/d' /etc/app/service.conf
sed -i 's/^port = 3000$/port = 8443/; s/^log_level = debug$/log_level = warn/; s/^tls_enabled = false$/tls_enabled = true/' /etc/app/service.conf`,
    },
    {
      // Trap: left comments in /etc/app/service.conf and forgot tls_enabled = true
      testcase: "all",
      pass: false,
      input: `set -e
cp /etc/app/service.conf /etc/app/service.conf.bak
cat <<'EOF' > /etc/app/service.conf
# cleaned config
[service]
name = orders-api
port = 8443
host = 0.0.0.0
log_level = warn
tls_enabled = false
workers = 4
EOF`,
    },
  ],
}

export default config
