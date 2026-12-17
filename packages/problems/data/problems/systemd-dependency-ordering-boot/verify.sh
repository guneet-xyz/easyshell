#!/bin/sh
set -u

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
KV="kv-store.service"
API="order-api.service"

# Check 1 (25 pts): Unit properties confirm Type=notify and After/Requires/PartOf ordering
c1_pass=false
c1_msg="Unit dependency or readiness properties do not match requirements."
_reload_kv=$(systemctl show -p NeedDaemonReload --value "$KV" 2>/dev/null || true)
_reload_api=$(systemctl show -p NeedDaemonReload --value "$API" 2>/dev/null || true)
_kv_type=$(systemctl show -p Type --value "$KV" 2>/dev/null || true)
_api_after=$(systemctl show -p After --value "$API" 2>/dev/null || true)
_api_requires=$(systemctl show -p Requires --value "$API" 2>/dev/null || true)
_api_partof=$(systemctl show -p PartOf --value "$API" 2>/dev/null || true)

_bad=""
[ "$_reload_kv" = "no" ] || _bad="${_bad} kv_NeedDaemonReload=${_reload_kv:-unknown}"
[ "$_reload_api" = "no" ] || _bad="${_bad} api_NeedDaemonReload=${_reload_api:-unknown}"
[ "$_kv_type" = "notify" ] || _bad="${_bad} kv_Type=${_kv_type:-unknown}"
printf '%s\n' "$_api_after" | grep -Eq '(^|[[:space:]])kv-store\.service([[:space:]]|$)' || _bad="${_bad} missing_After=kv-store.service"
printf '%s\n' "$_api_requires" | grep -Eq '(^|[[:space:]])kv-store\.service([[:space:]]|$)' || _bad="${_bad} missing_Requires=kv-store.service"
printf '%s\n' "$_api_partof" | grep -Eq '(^|[[:space:]])kv-store\.service([[:space:]]|$)' || _bad="${_bad} missing_PartOf=kv-store.service"

if [ -z "$_bad" ]; then
  c1_pass=true
  c1_msg="Verified Type=notify on kv-store.service and After/Requires/PartOf=kv-store.service on order-api.service."
  score=$((score + 25))
else
  c1_msg="Unit property check failed:${_bad}."
fi

# Check 2 (25 pts): Both services are enabled and active
c2_pass=false
c2_msg="Both kv-store.service and order-api.service must be enabled and active."
_kv_en=$(systemctl is-enabled "$KV" 2>/dev/null || true)
_api_en=$(systemctl is-enabled "$API" 2>/dev/null || true)
_kv_act=$(systemctl is-active "$KV" 2>/dev/null || true)
_api_act=$(systemctl is-active "$API" 2>/dev/null || true)

if [ "$_kv_en" = "enabled" ] && [ "$_api_en" = "enabled" ] && \
   [ "$_kv_act" = "active" ] && [ "$_api_act" = "active" ]; then
  c2_pass=true
  c2_msg="Both kv-store.service and order-api.service are enabled and active."
  score=$((score + 25))
else
  c2_msg="State mismatch: kv(enabled=${_kv_en:-unknown},active=${_kv_act:-unknown}), order-api(enabled=${_api_en:-unknown},active=${_api_act:-unknown})."
fi

# Check 3 (25 pts): Live cold-start dependency & readiness ordering test
c3_pass=false
c3_msg="Cold-start ordering test failed."
_cold_health=""
if [ "$c1_pass" = "true" ]; then
  systemctl stop "$API" "$KV" >/dev/null 2>&1 || true
  _restarts_before=$(systemctl show -p NRestarts --value "$API" 2>/dev/null || echo "0")
  if systemctl start "$API" >/dev/null 2>&1; then
    _i=0
    while [ "$_i" -lt 16 ]; do
      _cold_health=$(curl -fsS --max-time 2 http://127.0.0.1:9402/health 2>/dev/null || true)
      if [ -n "$_cold_health" ]; then
        break
      fi
      sleep 0.25
      _i=$((_i + 1))
    done
    _kv_post=$(systemctl is-active "$KV" 2>/dev/null || true)
    _api_post=$(systemctl is-active "$API" 2>/dev/null || true)
    _restarts_after=$(systemctl show -p NRestarts --value "$API" 2>/dev/null || echo "0")
    if [ "$_kv_post" = "active" ] && [ "$_api_post" = "active" ] && \
       [ "$_restarts_after" = "$_restarts_before" ] && [ -n "$_cold_health" ]; then
      c3_pass=true
      c3_msg="Cold-starting order-api.service pulled in kv-store.service, waited for READY=1, and started cleanly with 0 restarts."
      score=$((score + 25))
    else
      c3_msg="Post-cold-start mismatch: kv=${_kv_post:-unknown}, api=${_api_post:-unknown}, NRestarts=${_restarts_before}->${_restarts_after}."
    fi
  else
    c3_msg="systemctl start order-api.service returned non-zero after stopping both units."
  fi
fi

# Check 4 (25 pts): Live http://127.0.0.1:9402/health returns healthy JSON with upstream=ok
c4_pass=false
c4_msg="http://127.0.0.1:9402/health did not return healthy order-api JSON."
_health="$_cold_health"
if [ -z "$_health" ]; then
  _health=$(curl -fsS --max-time 2 http://127.0.0.1:9402/health 2>/dev/null || true)
fi
if [ -n "$_health" ]; then
  _st=$(printf '%s' "$_health" | jq -r '.status // empty' 2>/dev/null || true)
  _svc=$(printf '%s' "$_health" | jq -r '.service // empty' 2>/dev/null || true)
  _up=$(printf '%s' "$_health" | jq -r '.upstream // empty' 2>/dev/null || true)
  if [ "$_st" = "ok" ] && [ "$_svc" = "order-api" ] && [ "$_up" = "ok" ]; then
    c4_pass=true
    c4_msg="http://127.0.0.1:9402/health returned status=ok and upstream=ok."
    score=$((score + 25))
  else
    c4_msg="Unexpected /health payload: status=${_st:-none}, service=${_svc:-none}, upstream=${_up:-none}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Readiness & dependency unit properties","passed":%s,"weight":25,"message":"%s"},{"name":"Both services enabled and active","passed":%s,"weight":25,"message":"%s"},{"name":"Live cold-start ordering verification","passed":%s,"weight":25,"message":"%s"},{"name":"Live order-api /health & upstream check","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
