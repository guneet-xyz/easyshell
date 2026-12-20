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

_mem_dep=$(kubectl get deployment mem-worker -n troubleshoot -o json 2>/dev/null || true)
_cpu_dep=$(kubectl get deployment cpu-api -n troubleshoot -o json 2>/dev/null || true)

# Check 1 (25 pts): mem-worker memory limit is within [64Mi, 256Mi] with alpine:3.21 & workload preserved
c1_pass=false
c1_msg="Deployment mem-worker not found or memory limit outside 64Mi..256Mi."
if [ -n "$_mem_dep" ]; then
  _m_lim=$(printf '%s' "$_mem_dep" | jq -r '.spec.template.spec.containers[0].resources.limits.memory // ""' 2>/dev/null || true)
  _m_bytes=$(mem_to_bytes "$_m_lim")
  _m_img=$(printf '%s' "$_mem_dep" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("alpine:3\\.21$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _m_cmd=$(printf '%s' "$_mem_dep" | jq -r '[.spec.template.spec.containers[0].command[]?, .spec.template.spec.containers[0].args[]?] | join(" ")' 2>/dev/null || true)
  _m_wk_ok=false
  case "$_m_cmd" in
    *awk*allocated*) _m_wk_ok=true ;;
  esac
  if [ "$_m_bytes" -ge 67108864 ] && [ "$_m_bytes" -le 268435456 ] && [ "$_m_img" = "true" ] && [ "$_m_wk_ok" = "true" ]; then
    c1_pass=true
    c1_msg="mem-worker memory limit (${_m_lim}) is within 64Mi..256Mi with alpine:3.21 workload intact."
    score=$((score + 25))
  else
    c1_msg="mem-worker spec mismatch: limits.memory=${_m_lim:-none} (${_m_bytes}B), alpine_ok=${_m_img}, workload_intact=${_m_wk_ok}."
  fi
fi

# Check 2 (25 pts): mem-worker rollout complete (1/1 Ready) with active Pod Ready=True and 0 restarts
c2_pass=false
c2_msg="Deployment mem-worker is not Ready (1/1) with 0 restarts."
if [ -n "$_mem_dep" ] && [ "$c1_pass" = "true" ]; then
  _spec_r=$(printf '%s' "$_mem_dep" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_r=$(printf '%s' "$_mem_dep" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_r=$(printf '%s' "$_mem_dep" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _gen=$(printf '%s' "$_mem_dep" | jq -r '.metadata.generation // 0' 2>/dev/null || echo "0")
  _obs=$(printf '%s' "$_mem_dep" | jq -r '.status.observedGeneration // -1' 2>/dev/null || echo "-1")
  _m_pods=$(kubectl get pods -n troubleshoot -l app=mem-worker -o json 2>/dev/null || true)
  _m_healthy=$(printf '%s' "$_m_pods" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and .restartCount == 0))] | length' 2>/dev/null || echo "0")
  _m_bad=$(printf '%s' "$_m_pods" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and (.status.phase != "Running" or any(.status.containerStatuses[]?; .ready != true or .restartCount != 0)))] | length' 2>/dev/null || echo "1")
  if [ "$_spec_r" -ge 1 ] && [ "$_ready_r" = "$_spec_r" ] && [ "$_upd_r" = "$_spec_r" ] && [ "$_gen" = "$_obs" ] && [ "$_m_healthy" = "$_spec_r" ] && [ "$_m_bad" = "0" ]; then
    c2_pass=true
    c2_msg="mem-worker is Ready (${_ready_r}/${_spec_r}) with 0 restarts and no OOMKills."
    score=$((score + 25))
  else
    c2_msg="mem-worker health mismatch: ready=${_ready_r}/${_spec_r}, updated=${_upd_r}, healthy_0restart=${_m_healthy}, unhealthy=${_m_bad}."
  fi
fi

# Check 3 (25 pts): cpu-api CPU request explicitly set <= 250m with nginx:1.27-alpine
c3_pass=false
c3_msg="Deployment cpu-api not found or CPU request missing / exceeds 250m."
if [ -n "$_cpu_dep" ]; then
  _c_req=$(printf '%s' "$_cpu_dep" | jq -r '.spec.template.spec.containers[0].resources.requests.cpu // ""' 2>/dev/null || true)
  _c_milli=$(cpu_to_milli "$_c_req")
  _c_img=$(printf '%s' "$_cpu_dep" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_c_milli" -gt 0 ] && [ "$_c_milli" -le 250 ] && [ "$_c_img" = "true" ]; then
    c3_pass=true
    c3_msg="cpu-api CPU request (${_c_req} = ${_c_milli}m) is <= 250m on nginx:1.27-alpine."
    score=$((score + 25))
  else
    c3_msg="cpu-api spec mismatch: requests.cpu=${_c_req:-none} (${_c_milli}m), nginx_ok=${_c_img}."
  fi
fi

# Check 4 (25 pts): cpu-api rollout complete (1/1 Ready) with 0 restarts and live HTTP 200
c4_pass=false
c4_msg="Deployment cpu-api is not Ready (1/1) with 0 restarts and live HTTP 200."
if [ -n "$_cpu_dep" ] && [ "$c3_pass" = "true" ]; then
  _cspec_r=$(printf '%s' "$_cpu_dep" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _cready_r=$(printf '%s' "$_cpu_dep" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _cupd_r=$(printf '%s' "$_cpu_dep" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _cgen=$(printf '%s' "$_cpu_dep" | jq -r '.metadata.generation // 0' 2>/dev/null || echo "0")
  _cobs=$(printf '%s' "$_cpu_dep" | jq -r '.status.observedGeneration // -1' 2>/dev/null || echo "-1")
  _c_pods=$(kubectl get pods -n troubleshoot -l app=cpu-api -o json 2>/dev/null || true)
  _c_ip=$(printf '%s' "$_c_pods" | jq -r 'first(.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and .restartCount == 0)) | .status.podIP) // empty' 2>/dev/null || true)
  _c_bad=$(printf '%s' "$_c_pods" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and (.status.phase != "Running" or any(.status.containerStatuses[]?; .ready != true or .restartCount != 0)))] | length' 2>/dev/null || echo "1")
  _c_body=""
  if [ -n "$_c_ip" ]; then
    _c_body=$(curl -fsS --max-time 4 "http://${_c_ip}:80/" 2>/dev/null | tr -d '\r\n' || true)
  fi
  if [ "$_cspec_r" -ge 1 ] && [ "$_cready_r" = "$_cspec_r" ] && [ "$_cupd_r" = "$_cspec_r" ] && [ "$_cgen" = "$_cobs" ] && [ -n "$_c_ip" ] && [ "$_c_bad" = "0" ] && printf '%s' "$_c_body" | grep -q 'cpu-api'; then
    c4_pass=true
    c4_msg="cpu-api pod (${_c_ip}) is Ready=True with 0 restarts and returned HTTP 200."
    score=$((score + 25))
  else
    c4_msg="cpu-api health mismatch: ready=${_cready_r}/${_cspec_r}, updated=${_cupd_r}, pod_ip=${_c_ip:-none}, unhealthy=${_c_bad}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"mem-worker memory limit right-sized (64Mi-256Mi)","passed":%s,"weight":25,"message":"%s"},{"name":"mem-worker Ready (1/1) with 0 restarts","passed":%s,"weight":25,"message":"%s"},{"name":"cpu-api CPU request right-sized (<=250m)","passed":%s,"weight":25,"message":"%s"},{"name":"cpu-api Ready (1/1), 0 restarts & HTTP 200","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
