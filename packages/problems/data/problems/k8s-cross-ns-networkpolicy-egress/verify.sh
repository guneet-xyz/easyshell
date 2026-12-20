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

pod_is_ready() {
  _ns="$1"
  _pod="$2"
  kubectl get pod "$_pod" -n "$_ns" -o json 2>/dev/null \
    | jq -r '.status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true)' 2>/dev/null \
    | grep -qx 'true'
}

score=0
max_score=100

# Verify all pre-staged pods are Running & Ready before testing any allow/block paths
_pods_ready=false
if pod_is_ready frontend ui && pod_is_ready app-tier api && pod_is_ready data-tier db && pod_is_ready untrusted intruder; then
  _pods_ready=true
fi

# Check 1 (25 pts): NetworkPolicy api-netpol in app-tier selects app=api with both Ingress and Egress rules (no wildcards)
c1_pass=false
c1_msg="NetworkPolicy api-netpol missing or misconfigured in namespace app-tier."
_np_json=$(kubectl get networkpolicy api-netpol -n app-tier -o json 2>/dev/null || true)
if [ -n "$_np_json" ]; then
  _np_ok=$(printf '%s' "$_np_json" | jq -r '
    (.spec.podSelector.matchLabels.app == "api") and
    any((.spec.policyTypes // [])[]; . == "Ingress") and
    any((.spec.policyTypes // [])[]; . == "Egress") and
    any((.spec.ingress // [])[];
      any((.from // [])[];
        (.namespaceSelector.matchLabels.tier == "frontend") and
        (.podSelector.matchLabels.role == "ui")
      ) and
      any((.ports // [])[]; ((.protocol // "TCP") == "TCP") and (.port == 80))
    ) and
    (any((.spec.ingress // [])[];
      ((.from // []) | length == 0) or
      any((.from // [])[]; (. | length == 0) or ((.podSelector != null) and ((.podSelector | length) == 0) and (.namespaceSelector == null)) or ((.namespaceSelector != null) and ((.namespaceSelector | length) == 0) and (.podSelector == null)))
    ) | not) and
    any((.spec.egress // [])[];
      any((.to // [])[]; .namespaceSelector.matchLabels["kubernetes.io/metadata.name"] == "kube-system") and
      any((.ports // [])[]; (.protocol == "UDP") and (.port == 53)) and
      any((.ports // [])[]; ((.protocol // "TCP") == "TCP") and (.port == 53))
    ) and
    any((.spec.egress // [])[];
      any((.to // [])[];
        (.namespaceSelector.matchLabels.tier == "data") and
        (.podSelector.matchLabels.app == "db")
      ) and
      any((.ports // [])[]; ((.protocol // "TCP") == "TCP") and (.port == 80))
    ) and
    (any((.spec.egress // [])[];
      ((.to // []) | length == 0) or
      any((.to // [])[]; (. | length == 0) or ((.podSelector != null) and ((.podSelector | length) == 0) and (.namespaceSelector == null)) or ((.namespaceSelector != null) and ((.namespaceSelector | length) == 0) and (.podSelector == null)))
    ) | not)
  ' 2>/dev/null || echo "false")
  if [ "$_np_ok" = "true" ]; then
    c1_pass=true
    c1_msg="NetworkPolicy api-netpol verified with strict cross-namespace Ingress and Egress rules."
    score=$((score + 25))
  else
    c1_msg="api-netpol spec mismatch (requires podSelector app=api, Ingress+Egress, frontend/ui TCP 80, kube-system UDP+TCP 53, data/db TCP 80, no wildcards)."
  fi
fi

# Check 2 (25 pts): Live Ingress enforcement — ui -> api-svc ALLOW, intruder -> api-svc & api Pod IP BLOCK
c2_pass=false
c2_msg="Live ingress enforcement failed or pre-staged pods are not Running."
if [ "$_pods_ready" = "true" ]; then
  _ui_body=$(kubectl exec -n frontend ui -- wget -T 4 -qO- http://api-svc.app-tier.svc.cluster.local/ 2>/dev/null | tr -d '\r\n' || true)
  _ui_ok=false
  if printf '%s' "$_ui_body" | grep -q 'APP_TIER_API_OK'; then
    _ui_ok=true
  fi
  _api_ip=$(kubectl get pod api -n app-tier -o jsonpath='{.status.podIP}' 2>/dev/null || true)
  _intruder_svc_blocked=false
  _intruder_ip_blocked=false
  if ! kubectl exec -n untrusted intruder -- wget -T 3 -qO- http://api-svc.app-tier.svc.cluster.local/ >/dev/null 2>&1; then
    _intruder_svc_blocked=true
  fi
  if [ -n "$_api_ip" ]; then
    if ! kubectl exec -n untrusted intruder -- wget -T 3 -qO- "http://${_api_ip}:80/" >/dev/null 2>&1; then
      _intruder_ip_blocked=true
    fi
  fi
  if [ "$_ui_ok" = "true" ] && [ "$_intruder_svc_blocked" = "true" ] && [ "$_intruder_ip_blocked" = "true" ]; then
    c2_pass=true
    c2_msg="Live ingress verified: ui -> api-svc allowed; intruder -> api-svc and ${_api_ip}:80 blocked."
    score=$((score + 25))
  else
    c2_msg="Live ingress mismatch: ui_ok=${_ui_ok}, intruder_svc_blocked=${_intruder_svc_blocked}, intruder_ip_blocked=${_intruder_ip_blocked}."
  fi
fi

# Check 3 (25 pts): Live Egress allow — api -> db-svc.data-tier.svc.cluster.local returns DATA_TIER_DB_OK
c3_pass=false
c3_msg="Live egress allow failed: api could not resolve/reach db-svc in data-tier."
if [ "$_pods_ready" = "true" ]; then
  _db_body=$(kubectl exec -n app-tier api -- wget -T 4 -qO- http://db-svc.data-tier.svc.cluster.local/ 2>/dev/null | tr -d '\r\n' || true)
  if printf '%s' "$_db_body" | grep -q 'DATA_TIER_DB_OK'; then
    c3_pass=true
    c3_msg="Live egress allow verified: api -> db-svc.data-tier.svc.cluster.local returned DATA_TIER_DB_OK."
    score=$((score + 25))
  else
    c3_msg="api -> db-svc.data-tier failed (body=${_db_body:-no-response}; check CoreDNS 53 and data-tier 80 egress)."
  fi
fi

# Check 4 (25 pts): Live Egress block — api -> intruder-svc & intruder Pod IP actively blocked
c4_pass=false
c4_msg="Live egress block failed: api was still able to reach untrusted/intruder (or pods not Running)."
if [ "$_pods_ready" = "true" ]; then
  _intruder_ip=$(kubectl get pod intruder -n untrusted -o jsonpath='{.status.podIP}' 2>/dev/null || true)
  _egress_svc_blocked=false
  _egress_ip_blocked=false
  if ! kubectl exec -n app-tier api -- wget -T 3 -qO- http://intruder-svc.untrusted.svc.cluster.local/ >/dev/null 2>&1; then
    _egress_svc_blocked=true
  fi
  if [ -n "$_intruder_ip" ]; then
    if ! kubectl exec -n app-tier api -- wget -T 3 -qO- "http://${_intruder_ip}:80/" >/dev/null 2>&1; then
      _egress_ip_blocked=true
    fi
  fi
  if [ "$_egress_svc_blocked" = "true" ] && [ "$_egress_ip_blocked" = "true" ]; then
    c4_pass=true
    c4_msg="Live egress block verified: api -> intruder-svc and ${_intruder_ip}:80 denied by kube-router."
    score=$((score + 25))
  else
    c4_msg="api -> intruder was NOT blocked (svc_blocked=${_egress_svc_blocked}, ip_blocked=${_egress_ip_blocked})."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"NetworkPolicy api-netpol cross-ns Ingress+Egress spec","passed":%s,"weight":25,"message":"%s"},{"name":"Live Ingress: ui ALLOW & intruder BLOCK","passed":%s,"weight":25,"message":"%s"},{"name":"Live Egress: api -> CoreDNS & data-tier db-svc ALLOW","passed":%s,"weight":25,"message":"%s"},{"name":"Live Egress: api -> untrusted intruder BLOCK","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
