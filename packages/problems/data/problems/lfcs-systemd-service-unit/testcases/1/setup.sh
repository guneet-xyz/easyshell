#!/usr/bin/env bash
set -euo pipefail

if ! id -u metrics >/dev/null 2>&1; then
  useradd -r -M -s /usr/sbin/nologin metrics
fi

mkdir -p /var/lib/metrics-agent /etc/systemd/system/multi-user.target.wants
chown metrics:metrics /var/lib/metrics-agent
chmod 0750 /var/lib/metrics-agent

cat <<'EOF' > /usr/local/bin/metrics-agent
#!/usr/bin/env bash
set -euo pipefail
echo "metrics-agent listening ($*)"
EOF
chmod 0755 /usr/local/bin/metrics-agent

rm -f /etc/systemd/system/metrics-agent.service \
      /etc/systemd/system/multi-user.target.wants/metrics-agent.service
