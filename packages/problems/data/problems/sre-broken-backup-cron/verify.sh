#!/bin/sh
set -u

score=0
max_score=100

SCRIPT="/usr/local/bin/run-backup.sh"
CRON_FILE="/etc/cron.d/sre-backup"
LOCKFILE="/var/run/sre-backup.lock"
ARCHIVE="/var/backups/sre/latest.tar.gz"
CHECKSUM="/var/backups/sre/latest.tar.gz.sha256"

# Check 1 (20 pts): /usr/local/bin/run-backup.sh is executable and passes bash -n
c1_pass=false
c1_msg="/usr/local/bin/run-backup.sh is not executable or has syntax errors."
if [ -f "$SCRIPT" ] && [ -x "$SCRIPT" ] && bash -n "$SCRIPT" >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="/usr/local/bin/run-backup.sh is executable and passes bash -n."
  score=$((score + 20))
elif [ -f "$SCRIPT" ] && [ ! -x "$SCRIPT" ]; then
  c1_msg="/usr/local/bin/run-backup.sh is missing execute permission."
elif [ -f "$SCRIPT" ]; then
  c1_msg="/usr/local/bin/run-backup.sh failed bash -n syntax validation."
fi

# Check 2 (20 pts): /etc/cron.d/sre-backup is root:root 0644, has /opt/sre-tools/bin in PATH, and schedules root at 0 2 * * *
c2_pass=false
c2_msg="/etc/cron.d/sre-backup is missing, has wrong permissions, lacks /opt/sre-tools/bin in PATH, or lacks the root user column."
if [ -f "$CRON_FILE" ]; then
  c_mode=$(stat -c '%a' "$CRON_FILE" 2>/dev/null || true)
  c_owner=$(stat -c '%U:%G' "$CRON_FILE" 2>/dev/null || true)
  has_path=false
  if grep -Eq '^[[:space:]]*PATH=.*(/opt/sre-tools/bin)' "$CRON_FILE" 2>/dev/null || \
     grep -Eq 'PATH=.*(/opt/sre-tools/bin)' "$SCRIPT" 2>/dev/null; then
    has_path=true
  fi
  has_sched=false
  if grep -Eq '^[[:space:]]*0[[:space:]]+2[[:space:]]+\*[[:space:]]+\*[[:space:]]+\*[[:space:]]+root[[:space:]]+.*\/usr\/local\/bin\/run-backup\.sh' "$CRON_FILE" 2>/dev/null; then
    has_sched=true
  fi
  if [ "$c_mode" = "644" ] && [ "$c_owner" = "root:root" ] && [ "$has_path" = "true" ] && [ "$has_sched" = "true" ]; then
    c2_pass=true
    c2_msg="/etc/cron.d/sre-backup is root:root 0644 with /opt/sre-tools/bin in PATH and valid 0 2 * * * root schedule."
    score=$((score + 20))
  elif [ "$c_mode" != "644" ] || [ "$c_owner" != "root:root" ]; then
    c2_msg="/etc/cron.d/sre-backup must be root:root 0644 (got ${c_owner} ${c_mode})."
  elif [ "$has_sched" != "true" ]; then
    c2_msg="/etc/cron.d/sre-backup must schedule '0 2 * * * root /usr/local/bin/run-backup.sh'."
  else
    c2_msg="/opt/sre-tools/bin is missing from PATH in /etc/cron.d/sre-backup (or run-backup.sh)."
  fi
fi

# Check 3 (20 pts): Stale /var/run/sre-backup.lock has been removed
c3_pass=false
c3_msg="Stale lockfile /var/run/sre-backup.lock still exists."
if [ ! -e "$LOCKFILE" ]; then
  c3_pass=true
  c3_msg="No stale /var/run/sre-backup.lock remains on disk."
  score=$((score + 20))
fi

# Check 4 (20 pts): /var/backups/sre/latest.tar.gz is a valid gzip tar archive with all /srv/app-data files
c4_pass=false
c4_msg="/var/backups/sre/latest.tar.gz is missing or does not contain all /srv/app-data files."
if [ -s "$ARCHIVE" ]; then
  entries=$(tar -tzf "$ARCHIVE" 2>/dev/null || true)
  if printf '%s\n' "$entries" | grep -q 'config\.yml' && \
     printf '%s\n' "$entries" | grep -q 'ledger\.csv' && \
     printf '%s\n' "$entries" | grep -q 'users\.json'; then
    c4_pass=true
    c4_msg="/var/backups/sre/latest.tar.gz is a valid gzip archive containing config.yml, ledger.csv, and users.json."
    score=$((score + 20))
  fi
fi

# Check 5 (20 pts): /var/backups/sre/latest.tar.gz.sha256 exists and passes sha256sum -c
c5_pass=false
c5_msg="/var/backups/sre/latest.tar.gz.sha256 is missing or failed sha256sum -c validation."
if [ -s "$CHECKSUM" ] && [ -s "$ARCHIVE" ]; then
  if (cd /var/backups/sre && sha256sum -c "$CHECKSUM" >/dev/null 2>&1); then
    c5_pass=true
    c5_msg="/var/backups/sre/latest.tar.gz.sha256 passed sha256sum -c verification."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"run-backup.sh is executable and passes bash -n","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/cron.d/sre-backup has valid PATH and root schedule","passed":%s,"weight":20,"message":"%s"},{"name":"Stale /var/run/sre-backup.lock removed","passed":%s,"weight":20,"message":"%s"},{"name":"/var/backups/sre/latest.tar.gz contains app-data files","passed":%s,"weight":20,"message":"%s"},{"name":"/var/backups/sre/latest.tar.gz.sha256 validates cleanly","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg" \
  "$c5_pass" "$c5_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
