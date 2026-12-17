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

# Check 1 (25 pts): ConfigMap processor-cfg has QUEUE_MODE=active
c1_pass=false
c1_msg="ConfigMap processor-cfg in namespace triage does not have QUEUE_MODE=active."
_qmode=$(kubectl get configmap processor-cfg -n triage -o jsonpath='{.data.QUEUE_MODE}' 2>/dev/null || true)
if [ "$_qmode" = "active" ]; then
  c1_pass=true
  c1_msg="ConfigMap processor-cfg has QUEUE_MODE=active."
  score=$((score + 25))
else
  c1_msg="ConfigMap processor-cfg QUEUE_MODE='${_qmode:-unset}' (expected 'active')."
fi

# Check 2 (25 pts): Deployment order-processor has 1/1 ready & updated replicas with both proxy and worker containers
c2_pass=false
c2_msg="Deployment order-processor in namespace triage is not ready with proxy and worker containers."
_dep_json=$(kubectl get deployment order-processor -n triage -o json 2>/dev/null || true)
if [ -n "$_dep_json" ]; then
  _spec_rep=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_rep=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_rep=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _has_both=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; .name == "proxy") and any(.spec.template.spec.containers[]?; .name == "worker")' 2>/dev/null || echo "false")
  if [ "$_spec_rep" -ge 1 ] && [ "$_ready_rep" = "$_spec_rep" ] && [ "$_upd_rep" = "$_spec_rep" ] && [ "$_has_both" = "true" ]; then
    c2_pass=true
    c2_msg="Deployment order-processor rollout complete (${_ready_rep}/${_spec_rep}) with proxy and worker containers."
    score=$((score + 25))
  else
    c2_msg="Deployment mismatch: ready=${_ready_rep}/${_spec_rep}, updated=${_upd_rep}, both_containers=${_has_both}."
  fi
fi

# Check 3 (25 pts): Active Pod has both proxy and worker containers Running & Ready
c3_pass=false
c3_msg="No active order-processor Pod has both proxy and worker Running and Ready."
_pods_json=$(kubectl get pods -n triage -l app=order-processor -o json 2>/dev/null || true)
_active_pod=$(printf '%s' "$_pods_json" | jq -r 'first(.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and ([(.status.containerStatuses // [])[] | select((.name == "proxy" or .name == "worker") and .ready == true and .state.running != null)] | length) == 2) | .metadata.name) // empty' 2>/dev/null || true)
if [ -n "$_active_pod" ]; then
  c3_pass=true
  c3_msg="Pod ${_active_pod} has both proxy and worker Running and Ready (2/2)."
  score=$((score + 25))
fi

# Check 4 (25 pts): worker container logs WORKER_READY mode=active without errors
c4_pass=false
c4_msg="worker container logs do not show WORKER_READY mode=active."
if [ -n "$_active_pod" ]; then
  _wlogs=$(kubectl logs -n triage "$_active_pod" -c worker 2>/dev/null || true)
  if printf '%s' "$_wlogs" | grep -q 'WORKER_READY mode=active' && ! printf '%s' "$_wlogs" | grep -q 'ERROR:'; then
    c4_pass=true
    c4_msg="worker container in ${_active_pod} logged 'WORKER_READY mode=active'."
    score=$((score + 25))
  else
    c4_msg="Unexpected worker logs: ${_wlogs:-empty}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"ConfigMap processor-cfg QUEUE_MODE=active","passed":%s,"weight":25,"message":"%s"},{"name":"Deployment order-processor rolled out (proxy + worker)","passed":%s,"weight":25,"message":"%s"},{"name":"Both proxy and worker containers Ready (2/2)","passed":%s,"weight":25,"message":"%s"},{"name":"worker container logs WORKER_READY mode=active","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
