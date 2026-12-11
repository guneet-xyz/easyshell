#!/usr/bin/env bash
set -euo pipefail

if ! id -u deployops >/dev/null 2>&1; then
  useradd -m -s /bin/bash deployops
fi

mkdir -p /run/sshd /etc/ssh/sshd_config.d
chmod 0755 /run/sshd
rm -f /etc/ssh/sshd_config.d/*.conf
ssh-keygen -A

cat <<'EOF' > /etc/ssh/sshd_config
Include /etc/ssh/sshd_config.d/*.conf

#Port 22
PermitRootLogin yes
PasswordAuthentication yes
PubkeyAuthentication no
MaxAuthTries 6
UsePAM yes
Subsystem sftp /usr/lib/openssh/sftp-server
EOF
chmod 0644 /etc/ssh/sshd_config
