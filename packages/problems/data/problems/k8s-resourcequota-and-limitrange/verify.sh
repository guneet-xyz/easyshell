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

run_awk() {
  if [ -n "$_BB" ]; then
    "$_BB" awk "$1"
  else
    awk "$1"
  fi
}

mem_to_bytes() {
  _v="$1"
  if [ -z "$_v" ]; then echo "-1"; return; fi
  printf '%s\n' "$_v" | run_awk '
    /^[0-9]+(\.[0-9]+)?Ki$/ { printf "%.0f\n", substr($0,1,length($0)-2) * 1024; next }
    /^[0-9]+(\.[0-9]+)?Mi$/ { printf "%.0f\n", substr($0,1,length($0)-2) * 1048576; next }
    /^[0-9]+(\.[0-9]+)?Gi$/ { printf "%.0f\n", substr($0,1,length($0)-2) * 1073741824; next }
    /^[0-9]+(\.[0-9]+)?Ti$/ { printf "%.0f\n", substr($0,1,length($0)-2) * 1099511627776; next }
    /^[0-9]+(\.[0-9]+)?[Kk]$/ { printf "%.0f\n", substr($0,1,length($0)-1) * 1000; next }
    /^[0-9]+(\.[0-9]+)?M$/ { printf "%.0f\n", substr($0,1,length($0)-1) * 1000000; next }
    /^[0-9]+(\.[0-9]+)?G$/ { printf "%.0f\n", substr($0,1,length($0)-1) * 1000000000; next }
    /^[0-9]+(\.[0-9]+)?T$/ { printf "%.0f\n", substr($0,1,length($0)-1) * 1000000000000; next }
    /^[0-9]+$/ { printf "%.0f\n", $0 + 0; next }
    { print "-1" }
  '
}

cpu_to_milli() {
  _v="$1"
  if [ -z "$_v" ]; then echo "-1"; return; fi
  printf '%s\n' "$_v" | run_awk '
    /^[0-9]+(\.[0-9]+)?m$/ { printf "%.0f\n", substr($0,1,length($0)-1) + 0; next }
    /^[0-9]+(\.[0-9]+)?$/ { printf "%.0f\n", ($0 + 0) * 1000; next }
    { print "-1" }
  '
}

score=0
max_score=100

# Check 1 (25 pts): LimitRange default-limits in team-alpha with exact Container defaults & defaultRequests
c1_pass=false
c1_msg="LimitRange default-limits not found or defaults mismatch in namespace team-alpha."
_lr_json=$(kubectl get limitrange default-limits -n team-alpha -o json 2>/dev/null || true)
if [ -n "$_lr_json" ]; then
  _lr_item=$(printf '%s' "$_lr_json" | jq -c 'first(.spec.limits[]? | select(.type == "Container")) // empty' 2>/dev/null || true)
  if [ -n "$_lr_item" ]; then
    _d_cpu=$(cpu_to_milli "$(printf '%s' "$_lr_item" | jq -r '.default.cpu // ""' 2>/dev/null || true)")
    _d_mem=$(mem_to_bytes "$(printf '%s' "$_lr_item" | jq -r '.default.memory // ""' 2>/dev/null || true)")
    _dr_cpu=$(cpu_to_milli "$(printf '%s' "$_lr_item" | jq -r '.defaultRequest.cpu // ""' 2>/dev/null || true)")
    _dr_mem=$(mem_to_bytes "$(printf '%s' "$_lr_item" | jq -r '.defaultRequest.memory // ""' 2>/dev/null || true)")
    if [ "$_d_cpu" = "200" ] && [ "$_d_mem" = "134217728" ] && [ "$_dr_cpu" = "100" ] && [ "$_dr_mem" = "67108864" ]; then
      c1_pass=true
      c1_msg="LimitRange default-limits verified: default=200m/128Mi, defaultRequest=100m/64Mi."
      score=$((score + 25))
    else
      c1_msg="LimitRange mismatch: default=${_d_cpu}m/${_d_mem}B, defaultRequest=${_dr_cpu}m/${_dr_mem}B."
    fi
  fi
fi

# Check 2 (25 pts): ResourceQuota team-quota in team-alpha with exact hard caps
c2_pass=false
c2_msg="ResourceQuota team-quota not found or hard limits mismatch in namespace team-alpha."
_rq_json=$(kubectl get resourcequota team-quota -n team-alpha -o json 2>/dev/null || true)
if [ -n "$_rq_json" ]; then
  _q_pods=$(printf '%s' "$_rq_json" | jq -r '.spec.hard.pods // ""' 2>/dev/null || true)
  _q_rcpu=$(cpu_to_milli "$(printf '%s' "$_rq_json" | jq -r '.spec.hard["requests.cpu"] // ""' 2>/dev/null || true)")
  _q_rmem=$(mem_to_bytes "$(printf '%s' "$_rq_json" | jq -r '.spec.hard["requests.memory"] // ""' 2>/dev/null || true)")
  _q_lcpu=$(cpu_to_milli "$(printf '%s' "$_rq_json" | jq -r '.spec.hard["limits.cpu"] // ""' 2>/dev/null || true)")
  _q_lmem=$(mem_to_bytes "$(printf '%s' "$_rq_json" | jq -r '.spec.hard["limits.memory"] // ""' 2>/dev/null || true)")
  if [ "$_q_pods" = "6" ] && [ "$_q_rcpu" = "1000" ] && [ "$_q_rmem" = "536870912" ] && [ "$_q_lcpu" = "2000" ] && [ "$_q_lmem" = "1073741824" ]; then
    c2_pass=true
    c2_msg="ResourceQuota team-quota verified: pods=6, req=1/512Mi, lim=2/1Gi."
    score=$((score + 25))
  else
    c2_msg="ResourceQuota mismatch: pods=${_q_pods:-none}, rcpu=${_q_rcpu}m, rmem=${_q_rmem}B, lcpu=${_q_lcpu}m, lmem=${_q_lmem}B."
  fi
fi

# Check 3 (25 pts): Deployment alpha-web (2/2 Ready) Pods have requests & limits enforced under team-quota
c3_pass=false
c3_msg="Deployment alpha-web is not 2/2 Ready with resources enforced under team-quota."
_dep_json=$(kubectl get deployment alpha-web -n team-alpha -o json 2>/dev/null || true)
_pods_json=$(kubectl get pods -n team-alpha -l app=alpha-web -o json 2>/dev/null || true)
if [ -n "$_dep_json" ] && [ "$c2_pass" = "true" ]; then
  _spec_r=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_r=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_r=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _avail_r=$(printf '%s' "$_dep_json" | jq -r '.status.availableReplicas // 0' 2>/dev/null || echo "0")
  _gen=$(printf '%s' "$_dep_json" | jq -r '.metadata.generation // 0' 2>/dev/null || echo "0")
  _obs=$(printf '%s' "$_dep_json" | jq -r '.status.observedGeneration // -1' 2>/dev/null || echo "-1")
  _img_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _gov_pods=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.spec.containers[]?; (.resources.requests.cpu // "") != "" and (.resources.requests.memory // "") != "" and (.resources.limits.cpu // "") != "" and (.resources.limits.memory // "") != ""))] | length' 2>/dev/null || echo "0")
  _used_pods=$(printf '%s' "$_rq_json" | jq -r '.status.used.pods // "0"' 2>/dev/null || echo "0")
  _used_rcpu=$(cpu_to_milli "$(printf '%s' "$_rq_json" | jq -r '.status.used["requests.cpu"] // ""' 2>/dev/null || true)")
  if [ "$_spec_r" = "2" ] && [ "$_ready_r" = "2" ] && [ "$_upd_r" = "2" ] && [ "$_avail_r" = "2" ] && [ "$_gen" = "$_obs" ] && [ "$_img_ok" = "true" ] && [ "$_gov_pods" = "2" ] && [ "$_used_pods" -ge 2 ] && [ "$_used_rcpu" -gt 0 ]; then
    c3_pass=true
    c3_msg="alpha-web has 2/2 governed nginx:1.27-alpine pods accounted in team-quota (used pods=${_used_pods})."
    score=$((score + 25))
  else
    c3_msg="Workload/quota mismatch: ready=${_ready_r}/${_spec_r}, upd=${_upd_r}, gov_pods=${_gov_pods}, used_pods=${_used_pods}, used_rcpu=${_used_rcpu}m."
  fi
fi

# Check 4 (25 pts): Both active alpha-web Pods Ready=True with 0 restarts and live HTTP 200
c4_pass=false
c4_msg="Active alpha-web Pods are not both Ready with 0 restarts and live HTTP 200."
if [ -n "$_pods_json" ]; then
  _healthy_cnt=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and .restartCount == 0))] | length' 2>/dev/null || echo "0")
  _bad_cnt=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and (.status.phase != "Running" or any(.status.containerStatuses[]?; .ready != true or .restartCount != 0)))] | length' 2>/dev/null || echo "1")
  _pod_ip=$(printf '%s' "$_pods_json" | jq -r 'first(.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and .restartCount == 0)) | .status.podIP) // empty' 2>/dev/null || true)
  _code="000"
  _body=""
  if [ -n "$_pod_ip" ]; then
    _code=$(curl -sS --max-time 4 -o /tmp/verify-189-body -w '%{http_code}' "http://${_pod_ip}:80/" 2>/dev/null || true)
    _code=${_code:-000}
    _body=$(tr -d '\r\n' < /tmp/verify-189-body 2>/dev/null || true)
    rm -f /tmp/verify-189-body
  fi
  if [ "$_healthy_cnt" = "2" ] && [ "$_bad_cnt" = "0" ] && [ "$_code" = "200" ] && printf '%s' "$_body" | grep -q 'alpha-web ok'; then
    c4_pass=true
    c4_msg="Both alpha-web pods are Ready=True with 0 restarts and ${_pod_ip}:80 returned HTTP 200."
    score=$((score + 25))
  else
    c4_msg="Pod health mismatch: healthy=${_healthy_cnt}, bad=${_bad_cnt}, ip=${_pod_ip:-none}, code=${_code}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"LimitRange default-limits configured","passed":%s,"weight":25,"message":"%s"},{"name":"ResourceQuota team-quota configured","passed":%s,"weight":25,"message":"%s"},{"name":"Deployment alpha-web (2/2) governed under quota","passed":%s,"weight":25,"message":"%s"},{"name":"Both alpha-web pods Ready (0 restarts) & HTTP 200","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
