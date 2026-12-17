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

# Check 1 (25 pts): NetworkPolicy default-deny-ingress selects all pods ({}) and denies all Ingress
c1_pass=false
c1_msg="NetworkPolicy default-deny-ingress missing or misconfigured in namespace payments."
_deny_json=$(kubectl get networkpolicy default-deny-ingress -n payments -o json 2>/dev/null || true)
if [ -n "$_deny_json" ]; then
  _deny_ok=$(printf '%s' "$_deny_json" | jq -r '
    ((.spec.podSelector // {}) | length == 0) and
    any((.spec.policyTypes // [])[]; . == "Ingress") and
    ((.spec.ingress // []) | length == 0)
  ' 2>/dev/null || echo "false")
  if [ "$_deny_ok" = "true" ]; then
    c1_pass=true
    c1_msg="NetworkPolicy default-deny-ingress enforces default-deny Ingress across all pods in payments."
    score=$((score + 25))
  else
    c1_msg="default-deny-ingress spec mismatch (requires empty podSelector {}, policyTypes [Ingress], and no ingress rules)."
  fi
fi

# Check 2 (25 pts): NetworkPolicy allow-api-to-db allows ONLY app=api to app=db on TCP port 80
c2_pass=false
c2_msg="NetworkPolicy allow-api-to-db missing or misconfigured in namespace payments."
_allow_json=$(kubectl get networkpolicy allow-api-to-db -n payments -o json 2>/dev/null || true)
if [ -n "$_allow_json" ]; then
  _allow_ok=$(printf '%s' "$_allow_json" | jq -r '
    (.spec.podSelector.matchLabels.app == "db") and
    ((.spec.ingress // []) | length >= 1) and
    any(.spec.ingress[]?;
      any((.from // [])[]; .podSelector.matchLabels.app == "api") and
      any((.ports // [])[]; ((.protocol // "TCP") == "TCP") and (.port == 80))
    ) and
    (any(.spec.ingress[]?; any((.from // [])[]; (. | length == 0) or ((.podSelector != null) and ((.podSelector | length) == 0)))) | not)
  ' 2>/dev/null || echo "false")
  if [ "$_allow_ok" = "true" ]; then
    c2_pass=true
    c2_msg="NetworkPolicy allow-api-to-db permits app=api -> app=db on TCP/80 without wildcard peers."
    score=$((score + 25))
  else
    c2_msg="allow-api-to-db spec mismatch (requires podSelector app=db, from podSelector app=api, TCP port 80, no wildcard)."
  fi
fi

# Check 3 (25 pts): Live allow proof — api -> db-svc:80 returns PAYMENTS_DB_OK
c3_pass=false
c3_msg="Trusted pod api could not reach db-svc:80."
_api_body=$(kubectl exec -n payments api -- wget -T 3 -qO- http://db-svc/ 2>/dev/null | tr -d '\r\n' || true)
if printf '%s' "$_api_body" | grep -q 'PAYMENTS_DB_OK'; then
  c3_pass=true
  c3_msg="Live traffic proof: api -> db-svc:80 succeeded (PAYMENTS_DB_OK)."
  score=$((score + 25))
else
  c3_msg="api -> db-svc:80 failed (body=${_api_body:-no-response})."
fi

# Check 4 (25 pts): Live deny proof — rogue -> db-svc:80 AND rogue -> db pod IP are actively blocked by kube-router
c4_pass=false
c4_msg="Untrusted pod rogue was still able to reach db-svc:80 or db pod IP!"
_db_ip=$(kubectl get pod db -n payments -o jsonpath='{.status.podIP}' 2>/dev/null || true)
_rogue_svc_blocked=false
_rogue_ip_blocked=false
if ! kubectl exec -n payments rogue -- wget -T 3 -qO- http://db-svc/ >/dev/null 2>&1; then
  _rogue_svc_blocked=true
fi
if [ -n "$_db_ip" ]; then
  if ! kubectl exec -n payments rogue -- wget -T 3 -qO- "http://${_db_ip}:80/" >/dev/null 2>&1; then
    _rogue_ip_blocked=true
  fi
fi
if [ "$_rogue_svc_blocked" = "true" ] && [ "$_rogue_ip_blocked" = "true" ]; then
  c4_pass=true
  c4_msg="Live kube-router enforcement verified: rogue -> db-svc and rogue -> ${_db_ip}:80 actively blocked."
  score=$((score + 25))
else
  c4_msg="rogue was NOT blocked (svc_blocked=${_rogue_svc_blocked}, ip_blocked=${_rogue_ip_blocked})."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"NetworkPolicy default-deny-ingress in payments","passed":%s,"weight":25,"message":"%s"},{"name":"NetworkPolicy allow-api-to-db (app=api -> TCP/80)","passed":%s,"weight":25,"message":"%s"},{"name":"Live allow: api -> db-svc:80 returns 200","passed":%s,"weight":25,"message":"%s"},{"name":"Live block: rogue -> db-svc & Pod IP denied","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
