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

_dep_json=$(kubectl get deployment health-api -n observability -o json 2>/dev/null || true)

# Check 1 (25 pts): readinessProbe httpGet path=/ port=80
c1_pass=false
c1_msg="Deployment health-api readinessProbe is missing or not targeting HTTP GET / on port 80."
if [ -n "$_dep_json" ]; then
  _rp_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; .readinessProbe.httpGet.path == "/" and (.readinessProbe.httpGet.port == 80 or .readinessProbe.httpGet.port == "80"))' 2>/dev/null || echo "false")
  if [ "$_rp_ok" = "true" ]; then
    c1_pass=true
    c1_msg="readinessProbe configured for httpGet path=/ on port 80."
    score=$((score + 25))
  else
    _rp_cur=$(printf '%s' "$_dep_json" | jq -r 'first(.spec.template.spec.containers[]? | "\(.readinessProbe.httpGet.path // "none"):\(.readinessProbe.httpGet.port // "none")") // "none"' 2>/dev/null || true)
    c1_msg="readinessProbe mismatch: got ${_rp_cur:-none} (expected /:80)."
  fi
fi

# Check 2 (25 pts): livenessProbe httpGet path=/ port=80
c2_pass=false
c2_msg="Deployment health-api livenessProbe is missing or not targeting HTTP GET / on port 80."
if [ -n "$_dep_json" ]; then
  _lp_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; .livenessProbe.httpGet.path == "/" and (.livenessProbe.httpGet.port == 80 or .livenessProbe.httpGet.port == "80"))' 2>/dev/null || echo "false")
  if [ "$_lp_ok" = "true" ]; then
    c2_pass=true
    c2_msg="livenessProbe configured for httpGet path=/ on port 80."
    score=$((score + 25))
  else
    _lp_cur=$(printf '%s' "$_dep_json" | jq -r 'first(.spec.template.spec.containers[]? | "\(.livenessProbe.httpGet.path // "none"):\(.livenessProbe.httpGet.port // "none")") // "none"' 2>/dev/null || true)
    c2_msg="livenessProbe mismatch: got ${_lp_cur:-none} (expected /:80)."
  fi
fi

# Check 3 (25 pts): startupProbe configured with httpGet path=/ port=80
c3_pass=false
c3_msg="Deployment health-api startupProbe is missing or not targeting HTTP GET / on port 80."
if [ -n "$_dep_json" ]; then
  _sp_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; .startupProbe.httpGet.path == "/" and (.startupProbe.httpGet.port == 80 or .startupProbe.httpGet.port == "80"))' 2>/dev/null || echo "false")
  if [ "$_sp_ok" = "true" ]; then
    c3_pass=true
    c3_msg="startupProbe configured for httpGet path=/ on port 80."
    score=$((score + 25))
  else
    _sp_cur=$(printf '%s' "$_dep_json" | jq -r 'first(.spec.template.spec.containers[]? | "\(.startupProbe.httpGet.path // "none"):\(.startupProbe.httpGet.port // "none")") // "none"' 2>/dev/null || true)
    c3_msg="startupProbe mismatch: got ${_sp_cur:-none} (expected /:80)."
  fi
fi

# Check 4 (25 pts): Rollout complete, active Pod Ready=True with 0 restarts, live HTTP 200
c4_pass=false
c4_msg="Deployment health-api is not Ready with 0 restarts and live HTTP 200."
if [ -n "$_dep_json" ]; then
  _spec_rep=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_rep=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_rep=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _pods_json=$(kubectl get pods -n observability -l app=health-api -o json 2>/dev/null || true)
  _pod_ip=$(printf '%s' "$_pods_json" | jq -r 'first(.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and .restartCount == 0)) | .status.podIP) // empty' 2>/dev/null || true)
  _http_body=""
  if [ -n "$_pod_ip" ]; then
    _http_body=$(curl -fsS --max-time 4 "http://${_pod_ip}:80/" 2>/dev/null | tr -d '\r\n' || true)
  fi
  if [ "$_spec_rep" -ge 1 ] && [ "$_ready_rep" = "$_spec_rep" ] && [ "$_upd_rep" = "$_spec_rep" ] && [ -n "$_pod_ip" ] && printf '%s' "$_http_body" | grep -q 'health-api'; then
    c4_pass=true
    c4_msg="Active health-api pod (${_pod_ip}) is Ready=True with 0 restarts and returned HTTP 200."
    score=$((score + 25))
  else
    c4_msg="Runtime health mismatch: ready=${_ready_rep}/${_spec_rep}, updated=${_upd_rep}, healthy_zero_restart_ip=${_pod_ip:-none}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"readinessProbe targets HTTP GET / on port 80","passed":%s,"weight":25,"message":"%s"},{"name":"livenessProbe targets HTTP GET / on port 80","passed":%s,"weight":25,"message":"%s"},{"name":"startupProbe added on HTTP GET / port 80","passed":%s,"weight":25,"message":"%s"},{"name":"Pod Ready=True with 0 restarts & live HTTP 200","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
