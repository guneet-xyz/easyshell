#!/usr/bin/env bash
set -euo pipefail

if ! id -u reportbot >/dev/null 2>&1; then
  useradd -m -s /bin/bash reportbot
fi

mkdir -p /opt/reporting/bin /var/spool/reports
rm -f /var/spool/reports/latest.txt

cat <<'EOF' > /opt/reporting/bin/fmt-report
#!/usr/bin/env bash
set -euo pipefail
printf 'REPORT_STATUS=synced\nGENERATED_BY=%s\n' "$(id -un)"
EOF
chmod 0755 /opt/reporting/bin/fmt-report

# Plant Defect 1 & 2 & 3: CRLF line endings, non-executable mode 0644, missing /opt/reporting/bin in PATH
printf '#!/usr/bin/env bash\r\nset -euo pipefail\r\nfmt-report > /var/spool/reports/latest.txt\r\n' > /usr/local/bin/report-sync.sh
chmod 0644 /usr/local/bin/report-sync.sh

# Plant Defect 4: /var/spool/reports owned by root:root (0750), unwritable by reportbot
chown root:root /var/spool/reports
chmod 0750 /var/spool/reports

# Plant Defect 5: /etc/cron.d/report-sync missing the username field (reportbot)
cat <<'EOF' > /etc/cron.d/report-sync
*/10 * * * * /usr/local/bin/report-sync.sh
EOF
chown root:root /etc/cron.d/report-sync
chmod 0644 /etc/cron.d/report-sync
