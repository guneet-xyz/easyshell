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

_pod_json=$(kubectl get pod web-bundle -n app-design -o json 2>/dev/null || true)

# Check 1 (25 pts): Pod web-bundle exists in app-design with initContainer + 2 containers (nginx + busybox) and imagePullPolicy Never
c1_pass=false
c1_msg="Pod web-bundle not found in namespace app-design."
if [ -n "$_pod_json" ]; then
  _init_ok=$(printf '%s' "$_pod_json" | jq -r '((.spec.initContainers // []) | length >= 1) and any(.spec.initContainers[]?; (.image | test("busybox:1\\.36$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _ctr_cnt=$(printf '%s' "$_pod_json" | jq -r '(.spec.containers // []) | length' 2>/dev/null || echo "0")
  _nginx_ok=$(printf '%s' "$_pod_json" | jq -r 'any(.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _sidecar_ok=$(printf '%s' "$_pod_json" | jq -r 'any(.spec.containers[]?; (.image | test("busybox:1\\.36$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_init_ok" = "true" ] && [ "$_ctr_cnt" = "2" ] && [ "$_nginx_ok" = "true" ] && [ "$_sidecar_ok" = "true" ]; then
    c1_pass=true
    c1_msg="Pod web-bundle has busybox initContainer plus nginx and busybox sidecar containers with imagePullPolicy: Never."
    score=$((score + 25))
  else
    c1_msg="Pod spec mismatch: init_ok=${_init_ok}, containers=${_ctr_cnt}, nginx_ok=${_nginx_ok}, sidecar_ok=${_sidecar_ok}."
  fi
fi

# Check 2 (25 pts): Shared emptyDir volume mounted in initContainer, nginx (/usr/share/nginx/html), and sidecar
c2_pass=false
c2_msg="Shared emptyDir volume is not mounted across initContainer, nginx, and sidecar."
_sidecar_name=""
_sidecar_mount=""
if [ -n "$_pod_json" ]; then
  _shared_vol=$(printf '%s' "$_pod_json" | jq -r '
    [(.spec.volumes // [])[] | select(.emptyDir != null) | .name] as $ed |
    [(.spec.initContainers // [])[] | (.volumeMounts // [])[] | select(.mountPath == "/work") | .name] as $im |
    [(.spec.containers // [])[] | select(.image | test("nginx:1\\.27-alpine$")) | (.volumeMounts // [])[] | select(.mountPath == "/usr/share/nginx/html") | .name] as $nm |
    [(.spec.containers // [])[] | select(.image | test("busybox:1\\.36$")) | (.volumeMounts // [])[] | .name] as $sm |
    ($ed[] | select((. as $v | $im | index($v)) != null and (. as $v | $nm | index($v)) != null and (. as $v | $sm | index($v)) != null)) // empty
  ' 2>/dev/null | head -n 1 || true)
  if [ -n "$_shared_vol" ]; then
    _sidecar_name=$(printf '%s' "$_pod_json" | jq -r --arg v "$_shared_vol" 'first(.spec.containers[]? | select((.image | test("busybox:1\\.36$")) and any(.volumeMounts[]?; .name == $v)) | .name) // empty' 2>/dev/null || true)
    _sidecar_mount=$(printf '%s' "$_pod_json" | jq -r --arg v "$_shared_vol" 'first(.spec.containers[]? | select(.image | test("busybox:1\\.36$")) | .volumeMounts[]? | select(.name == $v) | .mountPath) // empty' 2>/dev/null || true)
    c2_pass=true
    c2_msg="Shared emptyDir volume '${_shared_vol}' mounted across initContainer (/work), nginx (/usr/share/nginx/html), and sidecar (${_sidecar_mount:-/work})."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): InitContainer succeeded (exitCode 0) and both containers Running & Ready
c3_pass=false
c3_msg="Pod web-bundle initContainer or main containers are not Running and Ready."
if [ -n "$_pod_json" ]; then
  _phase=$(printf '%s' "$_pod_json" | jq -r '.status.phase // ""' 2>/dev/null || true)
  _init_done=$(printf '%s' "$_pod_json" | jq -r '((.status.initContainerStatuses // []) | length >= 1) and all(.status.initContainerStatuses[]?; .state.terminated.exitCode == 0)' 2>/dev/null || echo "false")
  _ready_cnt=$(printf '%s' "$_pod_json" | jq -r '[(.status.containerStatuses // [])[] | select(.ready == true and .state.running != null)] | length' 2>/dev/null || echo "0")
  if [ "$_phase" = "Running" ] && [ "$_init_done" = "true" ] && [ "$_ready_cnt" = "2" ]; then
    c3_pass=true
    c3_msg="InitContainer completed with exitCode 0 and both main containers are Running and Ready (2/2)."
    score=$((score + 25))
  else
    c3_msg="Runtime status mismatch: phase=${_phase:-unknown}, init_exit0=${_init_done}, ready_containers=${_ready_cnt}/2."
  fi
fi

# Check 4 (25 pts): Live HTTP curl to Pod IP returns init-generated content & sidecar reads index.html
c4_pass=false
c4_msg="Live HTTP request to Pod IP or sidecar volume read did not return 'Init Ready CKAD'."
if [ -n "$_pod_json" ] && [ "$c3_pass" = "true" ]; then
  _pod_ip=$(printf '%s' "$_pod_json" | jq -r '.status.podIP // ""' 2>/dev/null || true)
  _http_body=""
  if [ -n "$_pod_ip" ]; then
    _http_body=$(curl -fsS --max-time 4 "http://${_pod_ip}:80/" 2>/dev/null | tr -d '\r\n' || true)
  fi
  _sidecar_body=""
  if [ -n "$_sidecar_name" ] && [ -n "$_sidecar_mount" ]; then
    _sidecar_body=$(kubectl exec -n app-design web-bundle -c "$_sidecar_name" -- cat "${_sidecar_mount}/index.html" 2>/dev/null | tr -d '\r\n' || true)
  fi
  if printf '%s' "$_http_body" | grep -q 'Init Ready CKAD' && printf '%s' "$_sidecar_body" | grep -q 'Init Ready CKAD'; then
    c4_pass=true
    c4_msg="Pod IP ${_pod_ip}:80 served 'Init Ready CKAD' and sidecar '${_sidecar_name}' read the shared index.html."
    score=$((score + 25))
  else
    c4_msg="Live probe failed: pod_ip=${_pod_ip:-none}, http=${_http_body:-empty}, sidecar=${_sidecar_body:-empty}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Multi-container Pod spec (init + nginx + sidecar)","passed":%s,"weight":25,"message":"%s"},{"name":"Shared emptyDir mounted across all 3 containers","passed":%s,"weight":25,"message":"%s"},{"name":"Init succeeded & both containers Ready (2/2)","passed":%s,"weight":25,"message":"%s"},{"name":"Live Pod IP HTTP 200 & sidecar reads index.html","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
