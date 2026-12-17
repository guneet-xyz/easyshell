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

_dep_json=$(kubectl get deployment storefront -n release -o json 2>/dev/null || true)

# Check 1 (25 pts): Deployment storefront has 3/3 ready, updated, and available replicas with rollout complete
c1_pass=false
c1_msg="Deployment storefront not found in namespace release."
if [ -n "$_dep_json" ]; then
  _spec_rep=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_rep=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_rep=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _avail_rep=$(printf '%s' "$_dep_json" | jq -r '.status.availableReplicas // 0' 2>/dev/null || echo "0")
  _gen=$(printf '%s' "$_dep_json" | jq -r '.metadata.generation // 0' 2>/dev/null || echo "0")
  _obs=$(printf '%s' "$_dep_json" | jq -r '.status.observedGeneration // -1' 2>/dev/null || echo "-1")
  if [ "$_spec_rep" = "3" ] && [ "$_ready_rep" = "3" ] && [ "$_upd_rep" = "3" ] && [ "$_avail_rep" = "3" ] && [ "$_gen" = "$_obs" ]; then
    c1_pass=true
    c1_msg="Deployment storefront rollout complete with 3/3 ready, updated, and available replicas."
    score=$((score + 25))
  else
    c1_msg="Rollout incomplete: spec=${_spec_rep}, ready=${_ready_rep}, updated=${_upd_rep}, available=${_avail_rep}, gen=${_gen}/${_obs}."
  fi
fi

# Check 2 (25 pts): RollingUpdate strategy preserves maxSurge=1 and maxUnavailable=0
c2_pass=false
c2_msg="Deployment storefront RollingUpdate strategy (maxSurge=1, maxUnavailable=0) not configured."
if [ -n "$_dep_json" ]; then
  _stype=$(printf '%s' "$_dep_json" | jq -r '.spec.strategy.type // ""' 2>/dev/null || true)
  _surge=$(printf '%s' "$_dep_json" | jq -r '.spec.strategy.rollingUpdate.maxSurge // ""' 2>/dev/null || true)
  _unavail=$(printf '%s' "$_dep_json" | jq -r '.spec.strategy.rollingUpdate.maxUnavailable // ""' 2>/dev/null || true)
  if [ "$_stype" = "RollingUpdate" ] && [ "$_surge" = "1" ] && [ "$_unavail" = "0" ]; then
    c2_pass=true
    c2_msg="RollingUpdate strategy verified: maxSurge=1, maxUnavailable=0."
    score=$((score + 25))
  else
    c2_msg="Strategy mismatch: type=${_stype:-none}, maxSurge=${_surge:-none}, maxUnavailable=${_unavail:-none}."
  fi
fi

# Check 3 (25 pts): Template uses nginx:1.27-alpine (imagePullPolicy: Never) and all 3 active pods are healthy
c3_pass=false
c3_msg="Deployment storefront pods are not all running healthy nginx:1.27-alpine."
if [ -n "$_dep_json" ]; then
  _img_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _pods_json=$(kubectl get pods -n release -l app=storefront -o json 2>/dev/null || true)
  _healthy_cnt=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and (.image | test("nginx:1\\.27-alpine$"))))] | length' 2>/dev/null || echo "0")
  _bad_cnt=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and (.status.phase != "Running" or any(.status.containerStatuses[]?; .ready != true)))] | length' 2>/dev/null || echo "1")
  if [ "$_img_ok" = "true" ] && [ "$_healthy_cnt" = "3" ] && [ "$_bad_cnt" = "0" ]; then
    c3_pass=true
    c3_msg="All 3 storefront pods are Running and Ready on nginx:1.27-alpine with zero failing surge pods."
    score=$((score + 25))
  else
    c3_msg="Pod health mismatch: template_nginx=${_img_ok}, healthy_pods=${_healthy_cnt}, unhealthy_pods=${_bad_cnt}."
  fi
fi

# Check 4 (25 pts): Live HTTP 200 via storefront-svc ClusterIP
c4_pass=false
c4_msg="Live HTTP request to storefront-svc did not return HTTP 200 with Storefront v1 Live."
_svc_ip=$(kubectl get svc storefront-svc -n release -o jsonpath='{.spec.clusterIP}' 2>/dev/null || true)
if [ -n "$_svc_ip" ] && [ "$c1_pass" = "true" ]; then
  _code=$(curl -sS --max-time 4 -o /tmp/verify-172-body -w '%{http_code}' "http://${_svc_ip}:80/" 2>/dev/null || true)
  _code=${_code:-000}
  _body=$(tr -d '\r\n' < /tmp/verify-172-body 2>/dev/null || true)
  rm -f /tmp/verify-172-body
  if [ "$_code" = "200" ] && printf '%s' "$_body" | grep -q 'Storefront v1 Live'; then
    c4_pass=true
    c4_msg="storefront-svc (${_svc_ip}:80) returned HTTP 200 serving Storefront v1 Live."
    score=$((score + 25))
  else
    c4_msg="HTTP probe failed: ip=${_svc_ip}, code=${_code}, body=${_body:-empty}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Deployment storefront rollout complete (3/3)","passed":%s,"weight":25,"message":"%s"},{"name":"RollingUpdate maxSurge=1, maxUnavailable=0","passed":%s,"weight":25,"message":"%s"},{"name":"3 healthy nginx:1.27-alpine pods, 0 broken","passed":%s,"weight":25,"message":"%s"},{"name":"Live storefront-svc returns HTTP 200","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
