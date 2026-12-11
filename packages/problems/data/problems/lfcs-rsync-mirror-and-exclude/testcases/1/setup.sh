#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/web-src /srv/web-mirror
mkdir -p /srv/web-src/bin /srv/web-src/assets /srv/web-src/.cache /srv/web-src/assets/.cache
mkdir -p /srv/web-mirror/old-dir

cat <<'EOF' > /srv/web-src/index.html
<!doctype html>
<html><body><h1>Release 2.4</h1></body></html>
EOF

cat <<'EOF' > /srv/web-src/bin/deploy-hook.sh
#!/usr/bin/env bash
echo "deployed v2.4"
EOF

cat <<'EOF' > /srv/web-src/assets/logo.svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>
EOF

ln -s assets/logo.svg /srv/web-src/current

# Excluded transient artifacts
printf 'scratch\n' > /srv/web-src/scratch.tmp
printf 'build temp\n' > /srv/web-src/assets/build.tmp
printf 'cached html\n' > /srv/web-src/.cache/page-1.html
printf 'cached thumb\n' > /srv/web-src/assets/.cache/thumb.bin

chmod 0644 /srv/web-src/index.html /srv/web-src/assets/logo.svg
chmod 0750 /srv/web-src/bin/deploy-hook.sh

touch -d '2025-06-15 12:00:00 UTC' /srv/web-src/index.html
touch -d '2025-07-01 08:30:00 UTC' /srv/web-src/bin/deploy-hook.sh
touch -d '2025-06-20 09:15:00 UTC' /srv/web-src/assets/logo.svg

# Outdated and stale files in destination
printf '<h1>Old Release 1.0</h1>\n' > /srv/web-mirror/index.html
printf 'stale page\n' > /srv/web-mirror/stale-old.html
printf 'obsolete\n' > /srv/web-mirror/old-dir/obsolete.txt
