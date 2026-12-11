#!/bin/sh
set -u

score=0
max_score=100

tmp_orig=$(mktemp)
trap 'rm -f "$tmp_orig"' EXIT

cat <<'EOF' > "$tmp_orig"
# Production service configuration
# TODO: clean up before deployment

[service]
name = orders-api
# old port setting
port = 3000
host = 0.0.0.0
# duplicate port entry left from staging
port = 3000
log_level = debug
tls_enabled = false
workers = 4
# duplicate log_level
log_level = debug

# Deprecated settings below - remove entire section
[legacy]
compat_mode = true
fallback_port = 8080
EOF

# Check 1 (20 pts): Backup /etc/app/service.conf.bak matches original exactly
c1_pass=false
c1_msg="Backup file /etc/app/service.conf.bak does not exist."
if [ -f /etc/app/service.conf.bak ]; then
  if cmp -s "$tmp_orig" /etc/app/service.conf.bak; then
    c1_pass=true
    c1_msg="/etc/app/service.conf.bak is an exact backup of the original configuration."
    score=$((score + 20))
  else
    c1_msg="/etc/app/service.conf.bak does not match the original unmodified service.conf."
  fi
fi

# Check 2 (20 pts): No comments, blank lines, or [legacy] section/keys
c2_pass=false
c2_msg="File /etc/app/service.conf does not exist."
if [ -f /etc/app/service.conf ]; then
  if grep -Eq '^[[:space:]]*#' /etc/app/service.conf; then
    c2_msg="/etc/app/service.conf still contains comment lines."
  elif grep -Eq '^[[:space:]]*$' /etc/app/service.conf; then
    c2_msg="/etc/app/service.conf still contains blank lines."
  elif grep -Eq '^\[legacy\]|compat_mode|fallback_port' /etc/app/service.conf; then
    c2_msg="/etc/app/service.conf still contains the deprecated [legacy] section or keys."
  else
    c2_pass=true
    c2_msg="Comments, blank lines, and deprecated [legacy] section were cleanly removed."
    score=$((score + 20))
  fi
fi

# Check 3 (20 pts): No duplicate keys in /etc/app/service.conf
c3_pass=false
c3_msg="File /etc/app/service.conf does not exist."
if [ -f /etc/app/service.conf ]; then
  dup_keys=$(awk -F'=' '/=/{k=$1; gsub(/^[ \t]+|[ \t]+$/, "", k); count[k]++} END{for (k in count) if (count[k] > 1) print k}' /etc/app/service.conf 2>/dev/null || true)
  if [ -n "$dup_keys" ]; then
    c3_msg="Duplicate keys remain in /etc/app/service.conf."
  else
    c3_pass=true
    c3_msg="No duplicate keys exist in /etc/app/service.conf."
    score=$((score + 20))
  fi
fi

# Check 4 (40 pts): [service] section has exact required key = value entries and no extras
c4_pass=false
c4_msg="File /etc/app/service.conf does not exist."
if [ -f /etc/app/service.conf ]; then
  first_line=$(head -n 1 /etc/app/service.conf 2>/dev/null || true)
  line_count=$(wc -l < /etc/app/service.conf 2>/dev/null | tr -d '[:space:]')
  if [ "$first_line" != "[service]" ]; then
    c4_msg="/etc/app/service.conf must begin with the [service] section header."
  elif [ "$line_count" -ne 7 ]; then
    c4_msg="/etc/app/service.conf must contain exactly 7 lines ([service] plus 6 unique keys)."
  elif ! grep -Fxq 'name = orders-api' /etc/app/service.conf; then
    c4_msg="Missing or incorrect entry: name = orders-api."
  elif ! grep -Fxq 'port = 8443' /etc/app/service.conf; then
    c4_msg="Missing or incorrect entry: port = 8443."
  elif ! grep -Fxq 'host = 0.0.0.0' /etc/app/service.conf; then
    c4_msg="Missing or incorrect entry: host = 0.0.0.0."
  elif ! grep -Fxq 'log_level = warn' /etc/app/service.conf; then
    c4_msg="Missing or incorrect entry: log_level = warn."
  elif ! grep -Fxq 'tls_enabled = true' /etc/app/service.conf; then
    c4_msg="Missing or incorrect entry: tls_enabled = true."
  elif ! grep -Fxq 'workers = 4' /etc/app/service.conf; then
    c4_msg="Missing or incorrect entry: workers = 4."
  else
    c4_pass=true
    c4_msg="All required [service] settings are cleanly configured with exact values."
    score=$((score + 40))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Original backup saved at /etc/app/service.conf.bak","passed":%s,"weight":20,"message":"%s"},{"name":"Comments, blank lines, and [legacy] section removed","passed":%s,"weight":20,"message":"%s"},{"name":"Duplicate keys eliminated","passed":%s,"weight":20,"message":"%s"},{"name":"Production [service] settings exact","passed":%s,"weight":40,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
