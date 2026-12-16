#!/bin/sh
set -u

score=0
max_score=60

ENV_FILE="/etc/inventory/api.env"
SECRET_FILE="/etc/inventory/new-token.secret"
LOG_FILE="/var/log/inventory-sync.log"
SCRIPT="/usr/local/bin/sync-inventory.sh"

expected_token=$(tr -d ' \t\r\n' < "$SECRET_FILE" 2>/dev/null || true)

# Check 1 (20 pts): /etc/inventory/api.env is root:root mode 0600
c1_pass=false
c1_msg="/etc/inventory/api.env is missing or has insecure permissions."
if [ -f "$ENV_FILE" ]; then
  mode=$(stat -c '%a' "$ENV_FILE" 2>/dev/null || true)
  owner=$(stat -c '%U:%G' "$ENV_FILE" 2>/dev/null || true)
  if [ "$mode" = "600" ] && [ "$owner" = "root:root" ]; then
    c1_pass=true
    c1_msg="/etc/inventory/api.env is owned by root:root with mode 0600."
    score=$((score + 20))
  else
    c1_msg="/etc/inventory/api.env must be root:root 0600 (got ${owner} ${mode})."
  fi
fi

# Check 2 (20 pts): /etc/inventory/api.env contains rotated API_TOKEN and correct API_URL
c2_pass=false
c2_msg="/etc/inventory/api.env does not contain the rotated API_TOKEN and API_URL."
if [ -f "$ENV_FILE" ] && [ -n "$expected_token" ]; then
  # Read values safely in a subshell
  actual_url=$(sh -c '. /etc/inventory/api.env 2>/dev/null && printf "%s" "${API_URL:-}"' 2>/dev/null || true)
  actual_tok=$(sh -c '. /etc/inventory/api.env 2>/dev/null && printf "%s" "${API_TOKEN:-}"' 2>/dev/null || true)
  if [ "$actual_url" = "http://api:4000/v1/sync" ] && [ "$actual_tok" = "$expected_token" ]; then
    c2_pass=true
    c2_msg="/etc/inventory/api.env has the rotated API_TOKEN and intact API_URL."
    score=$((score + 20))
  elif [ "$actual_url" != "http://api:4000/v1/sync" ]; then
    c2_msg="API_URL in /etc/inventory/api.env must remain http://api:4000/v1/sync."
  else
    c2_msg="API_TOKEN in /etc/inventory/api.env does not match /etc/inventory/new-token.secret."
  fi
fi

# Check 3 (20 pts): sync-inventory.sh is executable and /var/log/inventory-sync.log shows a 200 synced entry
c3_pass=false
c3_msg="No successful HTTP 200 synced entry found in /var/log/inventory-sync.log."
if [ -x "$SCRIPT" ] && [ -f "$LOG_FILE" ]; then
  last_line=$(tail -n 1 "$LOG_FILE" 2>/dev/null || true)
  if printf '%s\n' "$last_line" | grep -q 'status=200' && printf '%s\n' "$last_line" | grep -q '"status":"synced"'; then
    c3_pass=true
    c3_msg="Latest /var/log/inventory-sync.log entry recorded an HTTP 200 synced response."
    score=$((score + 20))
  else
    c3_msg="Latest /var/log/inventory-sync.log entry is not a successful HTTP 200 sync."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/inventory/api.env hardened to root:root 0600","passed":%s,"weight":20,"message":"%s"},{"name":"api.env updated with rotated token and API_URL","passed":%s,"weight":20,"message":"%s"},{"name":"inventory-sync.log records HTTP 200 synced run","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
