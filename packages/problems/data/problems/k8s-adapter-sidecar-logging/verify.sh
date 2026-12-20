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

_pod_json=$(kubectl get pod web-adapter -n logging -o json 2>/dev/null || true)

# Check 1 (25 pts): Pod web-adapter in logging has 0 initContainers and 2 containers (nginx:1.27-alpine + adapter alpine:3.21) with Never pull policy
c1_pass=false
c1_msg="Pod web-adapter not found in namespace logging."
if [ -n "$_pod_json" ]; then
  _init_cnt=$(printf '%s' "$_pod_json" | jq -r '(.spec.initContainers // []) | length' 2>/dev/null || echo "-1")
  _ctr_cnt=$(printf '%s' "$_pod_json" | jq -r '(.spec.containers // []) | length' 2>/dev/null || echo "0")
  _nginx_ok=$(printf '%s' "$_pod_json" | jq -r 'any(.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _adapter_ok=$(printf '%s' "$_pod_json" | jq -r 'any(.spec.containers[]?; .name == "adapter" and (.image | test("alpine:3\\.21$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_init_cnt" = "0" ] && [ "$_ctr_cnt" = "2" ] && [ "$_nginx_ok" = "true" ] && [ "$_adapter_ok" = "true" ]; then
    c1_pass=true
    c1_msg="Pod web-adapter defines 2 containers (nginx:1.27-alpine and adapter alpine:3.21) with 0 initContainers and imagePullPolicy: Never."
    score=$((score + 25))
  else
    c1_msg="Pod spec mismatch: initContainers=${_init_cnt}, containers=${_ctr_cnt}, nginx_ok=${_nginx_ok}, adapter_ok=${_adapter_ok}."
  fi
fi

# Check 2 (25 pts): One shared emptyDir volume mounted at /var/log/nginx in both containers
c2_pass=false
c2_msg="Shared emptyDir volume is not mounted at /var/log/nginx in both nginx and adapter containers."
if [ -n "$_pod_json" ]; then
  _shared_vol=$(printf '%s' "$_pod_json" | jq -r '
    [(.spec.volumes // [])[] | select(.emptyDir != null) | .name] as $ed |
    [(.spec.containers // [])[] | select(.image | test("nginx:1\\.27-alpine$")) | (.volumeMounts // [])[] | select(.mountPath == "/var/log/nginx") | .name] as $nm |
    [(.spec.containers // [])[] | select(.name == "adapter") | (.volumeMounts // [])[] | select(.mountPath == "/var/log/nginx") | .name] as $am |
    ($ed[] | select((. as $v | $nm | index($v)) != null and (. as $v | $am | index($v)) != null)) // empty
  ' 2>/dev/null | head -n 1 || true)
  if [ -n "$_shared_vol" ]; then
    c2_pass=true
    c2_msg="Shared emptyDir volume '${_shared_vol}' mounted at /var/log/nginx in both containers."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): Both containers are Running and Ready (2/2)
c3_pass=false
c3_msg="Pod web-adapter containers are not Running and Ready (2/2)."
if [ -n "$_pod_json" ]; then
  _phase=$(printf '%s' "$_pod_json" | jq -r '.status.phase // ""' 2>/dev/null || true)
  _ready_cnt=$(printf '%s' "$_pod_json" | jq -r '[(.status.containerStatuses // [])[] | select(.ready == true and .state.running != null)] | length' 2>/dev/null || echo "0")
  if [ "$_phase" = "Running" ] && [ "$_ready_cnt" = "2" ]; then
    c3_pass=true
    c3_msg="Pod web-adapter is Running with 2/2 Ready containers."
    score=$((score + 25))
  else
    c3_msg="Runtime status mismatch: phase=${_phase:-unknown}, ready_containers=${_ready_cnt}/2."
  fi
fi

# Check 4 (25 pts): Live HTTP request to Pod :80 appears in `kubectl logs web-adapter -c adapter` with ADAPTER: prefix
c4_pass=false
c4_msg="Live HTTP request to web-adapter:80 was not reflected in adapter logs with 'ADAPTER:' prefix."
if [ -n "$_pod_json" ] && [ "$c3_pass" = "true" ]; then
  _pod_ip=$(printf '%s' "$_pod_json" | jq -r '.status.podIP // ""' 2>/dev/null || true)
  _tok="chk-$$-$(date +%s)"
  _http_code="000"
  if [ -n "$_pod_ip" ]; then
    _http_code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 4 "http://${_pod_ip}:80/?probe=${_tok}" 2>/dev/null || echo "000")
  fi
  _found="false"
  if [ "$_http_code" = "200" ]; then
    _i=0
    while [ "$_i" -lt 12 ]; do
      _logs=$(kubectl logs -n logging web-adapter -c adapter --tail=50 2>/dev/null || true)
      if printf '%s\n' "$_logs" | grep -E '^[[:space:]]*ADAPTER:' | grep -q "probe=${_tok}"; then
        _found="true"
        break
      fi
      sleep 0.5
      _i=$((_i + 1))
    done
  fi
  if [ "$_found" = "true" ]; then
    c4_pass=true
    c4_msg="Live HTTP 200 probe (?probe=${_tok}) to ${_pod_ip}:80 streamed into adapter logs with 'ADAPTER:' prefix."
    score=$((score + 25))
  else
    c4_msg="Live log streaming failed: pod_ip=${_pod_ip:-none}, http_code=${_http_code}, matched_adapter_log=${_found}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"2-container Pod spec (nginx + adapter, no init)","passed":%s,"weight":25,"message":"%s"},{"name":"Shared emptyDir mounted at /var/log/nginx","passed":%s,"weight":25,"message":"%s"},{"name":"Both containers Running & Ready (2/2)","passed":%s,"weight":25,"message":"%s"},{"name":"Live HTTP request logged with ADAPTER: prefix","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
