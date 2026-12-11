#!/bin/sh
set -u

score=0
max_score=100
CFG="/etc/logrotate.d/payments-api"

# Check 1 (25 pts): config exists, owned root:root, mode 0644, targets /var/log/payments-api/*.log, passes logrotate -d
c1_pass=false
c1_msg="Configuration file /etc/logrotate.d/payments-api does not exist."
if [ -f "$CFG" ]; then
  _owner=$(stat -c '%U:%G' "$CFG" 2>/dev/null || true)
  _mode=$(stat -c '%a' "$CFG" 2>/dev/null || true)
  if [ "$_owner" != "root:root" ] || [ "$_mode" != "644" ]; then
    c1_msg="/etc/logrotate.d/payments-api must be owned by root:root with mode 0644 (found ${_owner} ${_mode})."
  elif ! grep -Eq '^[[:space:]]*/var/log/payments-api/\*\.log([[:space:]]|\{)' "$CFG"; then
    c1_msg="/etc/logrotate.d/payments-api must target /var/log/payments-api/*.log."
  elif ! logrotate -d "$CFG" >/dev/null 2>&1; then
    c1_msg="logrotate -d /etc/logrotate.d/payments-api reported errors."
  else
    c1_pass=true
    c1_msg="/etc/logrotate.d/payments-api is valid (0644 root:root) and passes logrotate -d."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): all required directives present
c2_pass=false
c2_msg="Configuration file /etc/logrotate.d/payments-api does not exist."
if [ -f "$CFG" ]; then
  _missing=""
  grep -Eq '^[[:space:]]*daily([[:space:]]|$)' "$CFG" || _missing="${_missing} daily"
  grep -Eq '^[[:space:]]*rotate[[:space:]]+14([[:space:]]|$)' "$CFG" || _missing="${_missing} 'rotate 14'"
  grep -Eq '^[[:space:]]*compress([[:space:]]|$)' "$CFG" || _missing="${_missing} compress"
  grep -Eq '^[[:space:]]*delaycompress([[:space:]]|$)' "$CFG" || _missing="${_missing} delaycompress"
  grep -Eq '^[[:space:]]*missingok([[:space:]]|$)' "$CFG" || _missing="${_missing} missingok"
  grep -Eq '^[[:space:]]*notifempty([[:space:]]|$)' "$CFG" || _missing="${_missing} notifempty"
  grep -Eq '^[[:space:]]*create[[:space:]]+0?640[[:space:]]+payments[[:space:]]+adm([[:space:]]|$)' "$CFG" || _missing="${_missing} 'create 0640 payments adm'"
  if [ -z "$_missing" ]; then
    c2_pass=true
    c2_msg="All required logrotate directives are configured."
    score=$((score + 25))
  else
    c2_msg="/etc/logrotate.d/payments-api is missing required directive(s):${_missing}."
  fi
fi

# Check 3 (25 pts): forced rotation produced non-empty .log.1 files (uncompressed due to delaycompress)
c3_pass=false
c3_msg="Rotated log files /var/log/payments-api/api.log.1 and worker.log.1 were not found (run logrotate -f)."
if [ -s /var/log/payments-api/api.log.1 ] && [ -s /var/log/payments-api/worker.log.1 ]; then
  c3_pass=true
  c3_msg="Forced rotation succeeded: api.log.1 and worker.log.1 exist and contain the rotated log entries."
  score=$((score + 25))
elif [ -f /var/log/payments-api/api.log.1.gz ] || [ -f /var/log/payments-api/worker.log.1.gz ]; then
  c3_msg="Found .log.1.gz instead of uncompressed .log.1; verify delaycompress is configured before rotating."
fi

# Check 4 (25 pts): fresh api.log and worker.log created with mode 0640 and owner payments:adm
c4_pass=false
c4_msg="Fresh /var/log/payments-api/api.log or worker.log is missing."
if [ -f /var/log/payments-api/api.log ] && [ -f /var/log/payments-api/worker.log ]; then
  _o1=$(stat -c '%U:%G' /var/log/payments-api/api.log 2>/dev/null || true)
  _m1=$(stat -c '%a' /var/log/payments-api/api.log 2>/dev/null || true)
  _s1=$(stat -c '%s' /var/log/payments-api/api.log 2>/dev/null || true)
  _o2=$(stat -c '%U:%G' /var/log/payments-api/worker.log 2>/dev/null || true)
  _m2=$(stat -c '%a' /var/log/payments-api/worker.log 2>/dev/null || true)
  _s2=$(stat -c '%s' /var/log/payments-api/worker.log 2>/dev/null || true)
  if [ "$_o1" = "payments:adm" ] && [ "$_m1" = "640" ] && [ "$_o2" = "payments:adm" ] && [ "$_m2" = "640" ] && [ "$_s1" = "0" ] && [ "$_s2" = "0" ]; then
    c4_pass=true
    c4_msg="Fresh api.log and worker.log exist with owner payments:adm and mode 0640."
    score=$((score + 25))
  else
    c4_msg="Expected empty api.log and worker.log owned by payments:adm with mode 0640 after forced rotation."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Logrotate config valid (logrotate -d)","passed":%s,"weight":25,"message":"%s"},{"name":"All required policy directives present","passed":%s,"weight":25,"message":"%s"},{"name":"Forced rotation produced .log.1 files","passed":%s,"weight":25,"message":"%s"},{"name":"Fresh logs recreated as 0640 payments:adm","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
