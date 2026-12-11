#!/usr/bin/env bash
set -euo pipefail

mkdir -p /srv/packages /srv/ops
rm -f /srv/ops/pkg-audit.txt /srv/packages/ops-diag_1.2.0_all.deb

tmp_pkg=$(mktemp -d)
trap 'rm -rf "$tmp_pkg"' EXIT

mkdir -p "$tmp_pkg/DEBIAN" "$tmp_pkg/usr/local/bin" "$tmp_pkg/etc"

cat <<'EOF' > "$tmp_pkg/DEBIAN/control"
Package: ops-diag
Version: 1.2.0
Section: utils
Priority: optional
Architecture: all
Maintainer: EasyShell Ops <ops@easyshell.local>
Description: Lightweight operations diagnostics utility
 Provides a quick local diagnostics check for LFCS operations labs.
EOF

cat <<'EOF' > "$tmp_pkg/usr/local/bin/ops-diag"
#!/usr/bin/env bash
set -euo pipefail
echo "ops-diag 1.2.0 ok"
EOF
chmod 0755 "$tmp_pkg/usr/local/bin/ops-diag"

cat <<'EOF' > "$tmp_pkg/etc/ops-diag.conf"
mode=audit
format=plain
EOF
chmod 0644 "$tmp_pkg/etc/ops-diag.conf"

dpkg-deb --build --root-owner-group "$tmp_pkg" /srv/packages/ops-diag_1.2.0_all.deb >/dev/null
chmod 0644 /srv/packages/ops-diag_1.2.0_all.deb

# Ensure package is not pre-installed
dpkg --purge ops-diag >/dev/null 2>&1 || true
