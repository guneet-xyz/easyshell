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

_stable_json=$(kubectl get deployment checkout-stable -n release-canary -o json 2>/dev/null || true)
_canary_json=$(kubectl get deployment checkout-canary -n release-canary -o json 2>/dev/null || true)
_svc_json=$(kubectl get service checkout-svc -n release-canary -o json 2>/dev/null || true)
_ep_json=$(kubectl get endpoints checkout-svc -n release-canary -o json 2>/dev/null || true)

# Check 1 (25 pts): checkout-stable intact (4/4 ready, app=checkout, track=stable) & checkout-svc selects app=checkout
c1_pass=false
c1_msg="checkout-stable (4/4 ready) or Service checkout-svc (selector app=checkout) is missing or altered."
if [ -n "$_stable_json" ] && [ -n "$_svc_json" ]; then
  _s_des=$(printf '%s' "$_stable_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _s_rdy=$(printf '%s' "$_stable_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _s_app=$(printf '%s' "$_stable_json" | jq -r '.spec.template.metadata.labels.app // ""' 2>/dev/null || true)
  _s_trk=$(printf '%s' "$_stable_json" | jq -r '.spec.template.metadata.labels.track // ""' 2>/dev/null || true)
  _svc_sel_ok=$(printf '%s' "$_svc_json" | jq -r '(.spec.selector.app == "checkout") and (.spec.selector.track == null)' 2>/dev/null || echo "false")
  if [ "$_s_des" = "4" ] && [ "$_s_rdy" = "4" ] && [ "$_s_app" = "checkout" ] && [ "$_s_trk" = "stable" ] && [ "$_svc_sel_ok" = "true" ]; then
    c1_pass=true
    c1_msg="checkout-stable is intact (4/4 ready, app=checkout, track=stable) and checkout-svc selects app=checkout."
    score=$((score + 25))
  else
    c1_msg="Stable/Service mismatch: stable=${_s_rdy}/${_s_des}, labels=${_s_app}/${_s_trk}, svc_selector_ok=${_svc_sel_ok}."
  fi
fi

# Check 2 (25 pts): checkout-canary ready (1/1) with app=checkout, track=canary, nginx:1.27-alpine (Never)
c2_pass=false
c2_msg="Deployment checkout-canary not found in namespace release-canary."
if [ -n "$_canary_json" ]; then
  _c_des=$(printf '%s' "$_canary_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _c_rdy=$(printf '%s' "$_canary_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _c_app=$(printf '%s' "$_canary_json" | jq -r '.spec.template.metadata.labels.app // ""' 2>/dev/null || true)
  _c_trk=$(printf '%s' "$_canary_json" | jq -r '.spec.template.metadata.labels.track // ""' 2>/dev/null || true)
  _c_img=$(printf '%s' "$_canary_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_c_des" = "1" ] && [ "$_c_rdy" = "1" ] && [ "$_c_app" = "checkout" ] && [ "$_c_trk" = "canary" ] && [ "$_c_img" = "true" ]; then
    c2_pass=true
    c2_msg="checkout-canary is Ready (1/1) with labels app=checkout, track=canary and nginx:1.27-alpine (Never)."
    score=$((score + 25))
  else
    c2_msg="Canary mismatch: ready=${_c_rdy}/${_c_des}, labels=${_c_app:-none}/${_c_trk:-none}, img_ok=${_c_img}."
  fi
fi

# Check 3 (25 pts): Service checkout-svc exposes 5 ready Endpoints
c3_pass=false
c3_msg="Service checkout-svc does not have 5 ready Endpoints."
if [ -n "$_ep_json" ]; then
  _ep_cnt=$(printf '%s' "$_ep_json" | jq -r '[(.subsets // [])[] | (.addresses // [])[]] | length' 2>/dev/null || echo "0")
  if [ "$_ep_cnt" = "5" ]; then
    c3_pass=true
    c3_msg="Service checkout-svc exposes 5 ready Endpoints (4 stable + 1 canary)."
    score=$((score + 25))
  else
    c3_msg="Endpoint count mismatch: found ${_ep_cnt} ready endpoint(s), expected 5."
  fi
fi

# Check 4 (25 pts): Sampling checkout-svc ClusterIP returns BOTH v1-stable and v2-canary
c4_pass=false
c4_msg="Sampling checkout-svc did not observe both v1-stable and v2-canary responses."
if [ -n "$_svc_json" ] && [ "$c1_pass" = "true" ] && [ "$c2_pass" = "true" ] && [ "$c3_pass" = "true" ]; then
  _svc_ip=$(printf '%s' "$_svc_json" | jq -r '.spec.clusterIP // ""' 2>/dev/null || true)
  _seen_v1=0
  _seen_v2=0
  if [ -n "$_svc_ip" ] && [ "$_svc_ip" != "None" ]; then
    _i=0
    while [ "$_i" -lt 50 ]; do
      _body=$(curl -fsS --max-time 2 "http://${_svc_ip}:80/" 2>/dev/null | tr -d '\r\n' || true)
      if printf '%s' "$_body" | grep -q 'v1-stable'; then
        _seen_v1=$((_seen_v1 + 1))
      fi
      if printf '%s' "$_body" | grep -q 'v2-canary'; then
        _seen_v2=$((_seen_v2 + 1))
      fi
      if [ "$_seen_v1" -ge 1 ] && [ "$_seen_v2" -ge 1 ]; then
        break
      fi
      _i=$((_i + 1))
    done
  fi
  if [ "$_seen_v1" -ge 1 ] && [ "$_seen_v2" -ge 1 ]; then
    c4_pass=true
    c4_msg="Sampling checkout-svc (${_svc_ip}:80) observed both v1-stable (${_seen_v1}) and v2-canary (${_seen_v2})."
    score=$((score + 25))
  else
    c4_msg="Traffic split probe failed on ${_svc_ip:-none}: v1-stable=${_seen_v1}, v2-canary=${_seen_v2}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"checkout-stable (4/4) & checkout-svc selector intact","passed":%s,"weight":25,"message":"%s"},{"name":"checkout-canary (1/1, app=checkout, track=canary)","passed":%s,"weight":25,"message":"%s"},{"name":"checkout-svc exposes 5 ready Endpoints","passed":%s,"weight":25,"message":"%s"},{"name":"Live Service sampling returns v1-stable & v2-canary","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
