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

_dep_json=$(kubectl get deployment portal -n deploy-ops -o json 2>/dev/null || true)

# Check 1 (25 pts): RollingUpdate strategy (maxSurge=1, maxUnavailable=0) and Deployment unpaused
c1_pass=false
c1_msg="Deployment portal not found in namespace deploy-ops."
if [ -n "$_dep_json" ]; then
  _stype=$(printf '%s' "$_dep_json" | jq -r '.spec.strategy.type // ""' 2>/dev/null || true)
  _surge=$(printf '%s' "$_dep_json" | jq -r '.spec.strategy.rollingUpdate.maxSurge // ""' 2>/dev/null || true)
  _unavail=$(printf '%s' "$_dep_json" | jq -r '.spec.strategy.rollingUpdate.maxUnavailable // ""' 2>/dev/null || true)
  _paused=$(printf '%s' "$_dep_json" | jq -r '.spec.paused // false' 2>/dev/null || echo "true")
  if [ "$_stype" = "RollingUpdate" ] && [ "$_surge" = "1" ] && [ "$_unavail" = "0" ] && [ "$_paused" = "false" ]; then
    c1_pass=true
    c1_msg="RollingUpdate (maxSurge=1, maxUnavailable=0) verified and Deployment is unpaused."
    score=$((score + 25))
  else
    c1_msg="Strategy/pause mismatch: type=${_stype:-none}, maxSurge=${_surge:-none}, maxUnavailable=${_unavail:-none}, paused=${_paused}."
  fi
fi

# Check 2 (25 pts): Deployment scaled to 4 with 4/4 ready, updated, and available replicas
c2_pass=false
c2_msg="Deployment portal rollout is not complete at 4/4 replicas."
if [ -n "$_dep_json" ]; then
  _spec_rep=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_rep=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_rep=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _avail_rep=$(printf '%s' "$_dep_json" | jq -r '.status.availableReplicas // 0' 2>/dev/null || echo "0")
  _gen=$(printf '%s' "$_dep_json" | jq -r '.metadata.generation // 0' 2>/dev/null || echo "0")
  _obs=$(printf '%s' "$_dep_json" | jq -r '.status.observedGeneration // -1' 2>/dev/null || echo "-1")
  if [ "$_spec_rep" = "4" ] && [ "$_ready_rep" = "4" ] && [ "$_upd_rep" = "4" ] && [ "$_avail_rep" = "4" ] && [ "$_gen" = "$_obs" ]; then
    c2_pass=true
    c2_msg="Deployment portal rollout complete with 4/4 ready, updated, and available replicas."
    score=$((score + 25))
  else
    c2_msg="Rollout incomplete: spec=${_spec_rep}, ready=${_ready_rep}, updated=${_upd_rep}, available=${_avail_rep}, gen=${_gen}/${_obs}."
  fi
fi

# Check 3 (25 pts): Template sets RELEASE_CHANNEL=stable on nginx:1.27-alpine and all 4 live pods match
c3_pass=false
c3_msg="Deployment portal template or live pods missing RELEASE_CHANNEL=stable on nginx:1.27-alpine."
if [ -n "$_dep_json" ]; then
  _tpl_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never" and any(.env[]?; .name == "RELEASE_CHANNEL" and .value == "stable"))' 2>/dev/null || echo "false")
  _pods_json=$(kubectl get pods -n deploy-ops -l app=portal -o json 2>/dev/null || true)
  _healthy_cnt=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and (.image | test("nginx:1\\.27-alpine$"))) and any(.spec.containers[]?; any(.env[]?; .name == "RELEASE_CHANNEL" and .value == "stable")))] | length' 2>/dev/null || echo "0")
  _bad_cnt=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and (.status.phase != "Running" or any(.status.containerStatuses[]?; .ready != true)))] | length' 2>/dev/null || echo "1")
  if [ "$_tpl_ok" = "true" ] && [ "$_healthy_cnt" = "4" ] && [ "$_bad_cnt" = "0" ]; then
    c3_pass=true
    c3_msg="All 4 running portal pods use nginx:1.27-alpine with RELEASE_CHANNEL=stable."
    score=$((score + 25))
  else
    c3_msg="Template/pod mismatch: tpl_ok=${_tpl_ok}, matching_ready_pods=${_healthy_cnt}, unhealthy_pods=${_bad_cnt}."
  fi
fi

# Check 4 (25 pts): Annotation kubernetes.io/change-cause="enable-rolling-stable" present on Deployment
c4_pass=false
c4_msg="Deployment portal missing annotation kubernetes.io/change-cause=enable-rolling-stable."
if [ -n "$_dep_json" ]; then
  _cause=$(printf '%s' "$_dep_json" | jq -r '.metadata.annotations["kubernetes.io/change-cause"] // ""' 2>/dev/null || true)
  if [ "$_cause" = "enable-rolling-stable" ]; then
    c4_pass=true
    c4_msg="Deployment portal annotation kubernetes.io/change-cause=enable-rolling-stable verified."
    score=$((score + 25))
  else
    c4_msg="Annotation mismatch: got '${_cause:-none}' (expected 'enable-rolling-stable')."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"RollingUpdate strategy & Deployment unpaused","passed":%s,"weight":25,"message":"%s"},{"name":"Deployment portal scaled & complete (4/4)","passed":%s,"weight":25,"message":"%s"},{"name":"Env RELEASE_CHANNEL=stable on 4 nginx pods","passed":%s,"weight":25,"message":"%s"},{"name":"Annotation kubernetes.io/change-cause recorded","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
