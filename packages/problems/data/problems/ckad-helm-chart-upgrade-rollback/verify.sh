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

_status_json=$(helm status checkout -n shop -o json 2>/dev/null || true)

# Check 1 (25 pts): Helm release checkout deployed in namespace shop
c1_pass=false
c1_msg="Helm release checkout not found in namespace shop."
if [ -n "$_status_json" ]; then
  _rel_status=$(printf '%s' "$_status_json" | jq -r '.info.status // ""' 2>/dev/null || true)
  _rel_rev=$(printf '%s' "$_status_json" | jq -r '.version // 0' 2>/dev/null || echo "0")
  if [ "$_rel_status" = "deployed" ]; then
    c1_pass=true
    c1_msg="Helm release checkout in namespace shop is deployed (revision ${_rel_rev})."
    score=$((score + 25))
  else
    c1_msg="Helm release checkout status is '${_rel_status:-unknown}' (expected deployed)."
  fi
fi

# Check 2 (25 pts): Helm computed values have replicaCount=2 and bannerText=v2-live
c2_pass=false
c2_msg="Helm values for checkout do not match replicaCount=2 and bannerText='v2-live'."
if [ "$c1_pass" = "true" ]; then
  _vals_json=$(helm get values checkout -n shop --all -o json 2>/dev/null || true)
  _rep_val=$(printf '%s' "$_vals_json" | jq -r '.replicaCount // ""' 2>/dev/null || true)
  _banner_val=$(printf '%s' "$_vals_json" | jq -r '.bannerText // ""' 2>/dev/null || true)
  if [ "$_rep_val" = "2" ] && [ "$_banner_val" = "v2-live" ]; then
    c2_pass=true
    c2_msg="Helm release values verified: replicaCount=2, bannerText='v2-live'."
    score=$((score + 25))
  else
    c2_msg="Helm values mismatch: replicaCount=${_rep_val:-unset}, bannerText=${_banner_val:-unset}."
  fi
fi

# Check 3 (25 pts): Deployment checkout-web-app has 2/2 ready replicas running nginx:1.27-alpine
c3_pass=false
c3_msg="Deployment checkout-web-app in namespace shop is not ready with 2/2 replicas."
_dep_json=$(kubectl get deployment checkout-web-app -n shop -o json 2>/dev/null || true)
if [ -n "$_dep_json" ]; then
  _spec_rep=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_rep=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_rep=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _img_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_spec_rep" = "2" ] && [ "$_ready_rep" = "2" ] && [ "$_upd_rep" = "2" ] && [ "$_img_ok" = "true" ]; then
    c3_pass=true
    c3_msg="Deployment checkout-web-app has 2/2 ready nginx:1.27-alpine replicas."
    score=$((score + 25))
  else
    c3_msg="Deployment mismatch: spec=${_spec_rep}, ready=${_ready_rep}, updated=${_upd_rep}, img_ok=${_img_ok}."
  fi
fi

# Check 4 (25 pts): Live Service checkout-web-app serves HTTP 200 containing v2-live
c4_pass=false
c4_msg="Service checkout-web-app in namespace shop did not serve HTTP 200 with v2-live."
_svc_ip=$(kubectl get svc checkout-web-app -n shop -o jsonpath='{.spec.clusterIP}' 2>/dev/null || true)
if [ -n "$_svc_ip" ] && [ "$c3_pass" = "true" ]; then
  _code=$(curl -sS --max-time 4 -o /tmp/verify-173-body -w '%{http_code}' "http://${_svc_ip}:80/" 2>/dev/null || true)
  _code=${_code:-000}
  _body=$(tr -d '\r\n' < /tmp/verify-173-body 2>/dev/null || true)
  rm -f /tmp/verify-173-body
  if [ "$_code" = "200" ] && printf '%s' "$_body" | grep -q 'v2-live'; then
    c4_pass=true
    c4_msg="Service checkout-web-app (${_svc_ip}:80) returned HTTP 200 containing v2-live."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Helm release checkout deployed in shop","passed":%s,"weight":25,"message":"%s"},{"name":"Helm values: replicaCount=2 & bannerText=v2-live","passed":%s,"weight":25,"message":"%s"},{"name":"Deployment checkout-web-app 2/2 ready","passed":%s,"weight":25,"message":"%s"},{"name":"Live Service HTTP 200 contains v2-live","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
