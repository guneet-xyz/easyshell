#!/usr/bin/env bash
set -euo pipefail

if ! id -u opsuser >/dev/null 2>&1; then
  useradd -m -s /bin/bash opsuser
fi

mkdir -p /opt/ops-tools/bin

cat <<'EOF' > /opt/ops-tools/bin/ops-check
#!/usr/bin/env bash
set -euo pipefail
printf 'ops-check ok env=%s\n' "${OPS_ENV:-unset}"
EOF
chmod 0755 /opt/ops-tools/bin/ops-check

rm -f /etc/profile.d/ops-env.sh

if [ ! -f /etc/environment ]; then
  printf 'PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"\n' > /etc/environment
  chmod 0644 /etc/environment
else
  sed -i '/^APP_REGION=/d' /etc/environment
fi
