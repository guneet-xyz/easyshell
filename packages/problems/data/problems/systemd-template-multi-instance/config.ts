import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-template-multi-instance"

const config: ProblemConfig = {
  id: 148,
  slug: SLUG,
  title: "Deploy Multi-Instance Shards with a Systemd Template Unit",
  description:
    "Author a parameterized systemd template unit at /etc/systemd/system/shard-worker@.service using %i to run /usr/local/bin/shard-worker --port %i --data-dir /var/lib/shard-worker/%i with per-instance state directories and Restart=on-failure, then enable and start instances 8101, 8102, and 8103.",
  difficulty: "hard",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["services", "operations", "networking", "http"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/shard-worker@.service
[Unit]
Description=Shard Worker Instance %i
After=local-fs.target

[Service]
Type=simple
StateDirectory=shard-worker/%i
ExecStart=/usr/local/bin/shard-worker --port %i --data-dir /var/lib/shard-worker/%i
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now shard-worker@8101.service shard-worker@8102.service shard-worker@8103.service`,
    },
    {
      // Trap: creates three hardcoded individual unit files instead of a single template unit
      testcase: "all",
      pass: false,
      input: `set -e
for p in 8101 8102 8103; do
  cat <<EOF > "/etc/systemd/system/shard-worker@\${p}.service"
[Unit]
Description=Hardcoded Shard \${p}

[Service]
Type=simple
StateDirectory=shard-worker/\${p}
ExecStart=/usr/local/bin/shard-worker --port \${p} --data-dir /var/lib/shard-worker/\${p}
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF
done
systemctl daemon-reload
systemctl enable --now shard-worker@8101.service shard-worker@8102.service shard-worker@8103.service`,
    },
  ],
}

export default config
