#!/usr/bin/env bash
set -euo pipefail

groupadd finance
useradd -m -s /bin/bash auditor
useradd -m -s /bin/bash staleuser
useradd -m -s /bin/bash -G finance analyst

mkdir -p /srv/reports/2026
printf 'Annual financial summary\n' > /srv/reports/summary.txt
printf 'quarter,revenue\nQ1,125000\n' > /srv/reports/2026/q1.csv

chown -R root:root /srv/reports
chmod -R 0777 /srv/reports

# Plant overly permissive ACLs and staleuser access/default entries
setfacl -R -m u:staleuser:rwx,o::rwx /srv/reports
setfacl -d -m u:staleuser:rwx,o::rwx /srv/reports
setfacl -d -m u:staleuser:rwx,o::rwx /srv/reports/2026
