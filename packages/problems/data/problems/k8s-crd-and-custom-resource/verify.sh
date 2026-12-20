#!/bin/sh
set -u
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

if [ -x /.easyshell-ro/busybox ]; then
  _BB="/.easyshell-ro/busybox"
else
  _BB=""
fi

json_escape() {
  if [ -n "$_BB" ]; then
    printf '%s' "$1" \
      | "$_BB" tr '\r\n\t' '   ' \
      | "$_BB" tr -d '\000-\037\177' \
      | "$_BB" cut -c1-240 \
      | "$_BB" sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
  else
    printf '%s' "$1" \
      | tr '\r\n\t' '   ' \
      | tr -d '\000-\037\177' \
      | cut -c1-240 \
      | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
  fi
}

score=0
max_score=100

# Check 1 (25 pts): CRD backups.platform.easyshell.dev Established and Backup db-nightly valid in namespace platform
c1_pass=false
c1_msg="Backup CR db-nightly missing or spec mismatch in namespace platform."
_crd_est=$(kubectl get crd backups.platform.easyshell.dev -o jsonpath='{.status.conditions[?(@.type=="Established")].status}' 2>/dev/null || true)
_cr1_json=$(kubectl get backups.platform.easyshell.dev db-nightly -n platform -o json 2>/dev/null || true)
if [ "$_crd_est" = "True" ] && [ -n "$_cr1_json" ]; then
  _cr1_ok=$(printf '%s' "$_cr1_json" | jq -r '
    (.apiVersion == "platform.easyshell.dev/v1") and
    (.kind == "Backup") and
    (.spec.target == "postgres-primary") and
    ((.spec.retentionDays | type) == "number") and
    (.spec.retentionDays == 14) and
    (.spec.schedule == "0 2 * * *")
  ' 2>/dev/null || echo "false")
  if [ "$_cr1_ok" = "true" ]; then
    c1_pass=true
    c1_msg="Backup CR db-nightly verified in platform (target=postgres-primary, retentionDays=14, schedule='0 2 * * *')."
    score=$((score + 25))
  else
    c1_msg="Backup CR db-nightly spec mismatch (expected target=postgres-primary, retentionDays=14, schedule='0 2 * * *')."
  fi
fi

# Check 2 (25 pts): Backup CR redis-hourly valid in namespace platform
c2_pass=false
c2_msg="Backup CR redis-hourly missing or spec mismatch in namespace platform."
_cr2_json=$(kubectl get backups.platform.easyshell.dev redis-hourly -n platform -o json 2>/dev/null || true)
if [ "$_crd_est" = "True" ] && [ -n "$_cr2_json" ]; then
  _cr2_ok=$(printf '%s' "$_cr2_json" | jq -r '
    (.apiVersion == "platform.easyshell.dev/v1") and
    (.kind == "Backup") and
    (.spec.target == "redis-cache") and
    ((.spec.retentionDays | type) == "number") and
    (.spec.retentionDays == 3) and
    (.spec.schedule == "0 * * * *")
  ' 2>/dev/null || echo "false")
  if [ "$_cr2_ok" = "true" ]; then
    c2_pass=true
    c2_msg="Backup CR redis-hourly verified in platform (target=redis-cache, retentionDays=3, schedule='0 * * * *')."
    score=$((score + 25))
  else
    c2_msg="Backup CR redis-hourly spec mismatch (expected target=redis-cache, retentionDays=3, schedule='0 * * * *')."
  fi
fi

# Check 3 (25 pts): Exactly 2 Backup objects exist in namespace platform (db-nightly and redis-hourly)
c3_pass=false
c3_msg="Expected exactly 2 Backup CRs (db-nightly, redis-hourly) in namespace platform."
_list_json=$(kubectl get backups.platform.easyshell.dev -n platform -o json 2>/dev/null || true)
if [ -n "$_list_json" ]; then
  _names=$(printf '%s' "$_list_json" | jq -r '[.items[]?.metadata.name] | sort | join(",")' 2>/dev/null || true)
  if [ "$_names" = "db-nightly,redis-hourly" ]; then
    c3_pass=true
    c3_msg="Namespace platform contains the exact two Backup objects: db-nightly, redis-hourly."
    score=$((score + 25))
  else
    c3_msg="Backup list in platform mismatch: found [${_names:-none}]."
  fi
fi

# Check 4 (25 pts): /root/cr-report.txt exists and matches exact sorted <name> <target> <retentionDays> lines
c4_pass=false
c4_msg="/root/cr-report.txt is missing or does not match expected sorted report lines."
if [ -f /root/cr-report.txt ]; then
  _expected="db-nightly postgres-primary 14
redis-hourly redis-cache 3"
  _actual=$(sed 's/\r$//' /root/cr-report.txt 2>/dev/null || true)
  _lines=$(wc -l < /root/cr-report.txt 2>/dev/null | tr -d ' ' || echo "0")
  if [ "$_actual" = "$_expected" ] && [ "$_lines" -le 2 ]; then
    c4_pass=true
    c4_msg="/root/cr-report.txt matches exact sorted Backup summary report."
    score=$((score + 25))
  else
    c4_msg="/root/cr-report.txt content mismatch (lines=${_lines}, content='${_actual}')."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Backup CR db-nightly valid in platform","passed":%s,"weight":25,"message":"%s"},{"name":"Backup CR redis-hourly valid in platform","passed":%s,"weight":25,"message":"%s"},{"name":"Exact 2 Backup CRs in platform","passed":%s,"weight":25,"message":"%s"},{"name":"Sorted /root/cr-report.txt matches live CRs","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
