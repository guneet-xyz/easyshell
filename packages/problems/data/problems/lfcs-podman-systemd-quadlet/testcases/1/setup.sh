#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /srv/quadlet-site /etc/containers/systemd /etc/containers/registries.conf.d /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /srv/quadlet-site/index.html
<h1>Quadlet Edge Proxy OK</h1>
EOF
chmod 0644 /srv/quadlet-site/index.html

cat <<'EOF' > /etc/containers/registries.conf.d/99-easyshell-offline.conf
unqualified-search-registries = ["docker.io"]
short-name-mode = "permissive"

[aliases]
"alpine" = "docker.io/library/alpine"
"nginx" = "docker.io/library/nginx"
EOF
chmod 0644 /etc/containers/registries.conf.d/99-easyshell-offline.conf

cat <<'EOF' > /etc/containers/containers.conf
[network]
network_backend = "netavark"
EOF
chmod 0644 /etc/containers/containers.conf

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if [ ! -s /etc/resolv.conf ]; then
  printf 'nameserver 192.0.2.1\n' > /etc/resolv.conf
fi
if ! grep -q 'easyshell-vm' /etc/hosts 2>/dev/null; then
  printf '127.0.0.1 localhost easyshell-vm\n' > /etc/hosts
fi

if ! podman image exists docker.io/library/nginx:1.27-alpine 2>/dev/null; then
  podman load -q -i /var/cache/easyshell-images/nginx-1.27-alpine.tar >/dev/null
fi
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Pre-Load Offline Podman Nginx Image (Quadlet)
After=local-fs.target
Before=easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service
