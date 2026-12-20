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

_job_json=$(kubectl get job batch-worker -n batch-ops -o json 2>/dev/null || true)

# If the Job exists and still has active pods, wait briefly for completion so
# evaluation immediately after `kubectl apply` succeeds reliably.
if [ -n "$_job_json" ]; then
  _active=$(printf '%s' "$_job_json" | jq -r '.status.active // 0' 2>/dev/null || echo "0")
  _succ=$(printf '%s' "$_job_json" | jq -r '.status.succeeded // 0' 2>/dev/null || echo "0")
  if [ "$_active" != "0" ] && [ "$_succ" != "4" ]; then
    kubectl wait --for=condition=complete job/batch-worker -n batch-ops --timeout=20s >/dev/null 2>&1 || true
    _job_json=$(kubectl get job batch-worker -n batch-ops -o json 2>/dev/null || true)
  fi
fi

# Check 1 (25 pts): Job spec fields (completions=4, parallelism=2, backoffLimit=3, activeDeadlineSeconds=60)
c1_pass=false
c1_msg="Job batch-worker not found in namespace batch-ops."
if [ -n "$_job_json" ]; then
  _comp=$(printf '%s' "$_job_json" | jq -r '.spec.completions // -1' 2>/dev/null || echo "-1")
  _par=$(printf '%s' "$_job_json" | jq -r '.spec.parallelism // -1' 2>/dev/null || echo "-1")
  _back=$(printf '%s' "$_job_json" | jq -r '.spec.backoffLimit // -1' 2>/dev/null || echo "-1")
  _ddl=$(printf '%s' "$_job_json" | jq -r '.spec.activeDeadlineSeconds // -1' 2>/dev/null || echo "-1")
  if [ "$_comp" = "4" ] && [ "$_par" = "2" ] && [ "$_back" = "3" ] && [ "$_ddl" = "60" ]; then
    c1_pass=true
    c1_msg="Job batch-worker sets completions=4, parallelism=2, backoffLimit=3, and activeDeadlineSeconds=60."
    score=$((score + 25))
  else
    c1_msg="Job spec mismatch: completions=${_comp}, parallelism=${_par}, backoffLimit=${_back}, activeDeadlineSeconds=${_ddl}."
  fi
fi

# Check 2 (25 pts): Pod template uses busybox:1.36 with imagePullPolicy: Never and valid restartPolicy
c2_pass=false
c2_msg="Job batch-worker Pod template does not use busybox:1.36 with imagePullPolicy: Never."
if [ -n "$_job_json" ]; then
  _img_ok=$(printf '%s' "$_job_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("busybox:1\\.36$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _rp=$(printf '%s' "$_job_json" | jq -r '.spec.template.spec.restartPolicy // ""' 2>/dev/null || true)
  if [ "$_img_ok" = "true" ] && { [ "$_rp" = "Never" ] || [ "$_rp" = "OnFailure" ]; }; then
    c2_pass=true
    c2_msg="Pod template uses busybox:1.36 with imagePullPolicy: Never and restartPolicy=${_rp}."
    score=$((score + 25))
  else
    c2_msg="Template mismatch: img_ok=${_img_ok}, restartPolicy=${_rp:-none}."
  fi
fi

# Check 3 (25 pts): Job reached Complete with status.succeeded == 4 and 0 failures
c3_pass=false
c3_msg="Job batch-worker has not completed with 4 succeeded Pods."
if [ -n "$_job_json" ]; then
  _succ=$(printf '%s' "$_job_json" | jq -r '.status.succeeded // 0' 2>/dev/null || echo "0")
  _fail=$(printf '%s' "$_job_json" | jq -r '.status.failed // 0' 2>/dev/null || echo "0")
  _complete=$(printf '%s' "$_job_json" | jq -r 'any(.status.conditions[]?; .type == "Complete" and .status == "True")' 2>/dev/null || echo "false")
  if [ "$_succ" = "4" ] && [ "$_fail" = "0" ] && [ "$_complete" = "true" ]; then
    c3_pass=true
    c3_msg="Job batch-worker reached Complete with status.succeeded=4 and status.failed=0."
    score=$((score + 25))
  else
    c3_msg="Job status mismatch: succeeded=${_succ}, failed=${_fail}, complete=${_complete}."
  fi
fi

# Check 4 (25 pts): 4 Succeeded Pods produced clean logs containing "work-done"
c4_pass=false
c4_msg="Fewer than 4 Succeeded Pods for batch-worker emitted 'work-done' in their logs."
if [ -n "$_job_json" ]; then
  _pods=$(kubectl get pods -n batch-ops -l job-name=batch-worker -o json 2>/dev/null \
    | jq -r '.items[] | select(.status.phase == "Succeeded") | .metadata.name' 2>/dev/null || true)
  _match_cnt=0
  _succ_pods=0
  for _p in $_pods; do
    _succ_pods=$((_succ_pods + 1))
    _plog=$(kubectl logs -n batch-ops "$_p" 2>/dev/null || true)
    if printf '%s' "$_plog" | grep -q 'work-done'; then
      _match_cnt=$((_match_cnt + 1))
    fi
  done
  if [ "$_match_cnt" -ge 4 ]; then
    c4_pass=true
    c4_msg="Verified ${_match_cnt}/${_succ_pods} Succeeded batch-worker Pods emitted 'work-done'."
    score=$((score + 25))
  else
    c4_msg="Pod log check failed: ${_match_cnt} of ${_succ_pods} Succeeded Pods logged 'work-done' (need 4)."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Job spec (completions, parallelism, backoffLimit, deadline)","passed":%s,"weight":25,"message":"%s"},{"name":"Pod template (busybox:1.36, Never pull policy)","passed":%s,"weight":25,"message":"%s"},{"name":"Job Complete with status.succeeded == 4","passed":%s,"weight":25,"message":"%s"},{"name":"4 Succeeded Pods logged work-done","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
