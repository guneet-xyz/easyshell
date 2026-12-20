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

_pv_json=$(kubectl get pv ledger-pv -o json 2>/dev/null || true)
_pvc_json=$(kubectl get pvc ledger-pvc -n finance -o json 2>/dev/null || true)
_dep_json=$(kubectl get deployment ledger-web -n finance -o json 2>/dev/null || true)

# Check 1 (25 pts): Static PV ledger-pv (200Mi, ReadWriteOnce, storageClassName=manual, Retain, hostPath=/srv/k8s-pv/ledger)
c1_pass=false
c1_msg="PersistentVolume ledger-pv not found."
if [ -n "$_pv_json" ]; then
  _cap=$(printf '%s' "$_pv_json" | jq -r '.spec.capacity.storage // ""' 2>/dev/null || true)
  _rwo=$(printf '%s' "$_pv_json" | jq -r 'any(.spec.accessModes[]?; . == "ReadWriteOnce")' 2>/dev/null || echo "false")
  _sc=$(printf '%s' "$_pv_json" | jq -r '.spec.storageClassName // ""' 2>/dev/null || true)
  _reclaim=$(printf '%s' "$_pv_json" | jq -r '.spec.persistentVolumeReclaimPolicy // ""' 2>/dev/null || true)
  _hpath=$(printf '%s' "$_pv_json" | jq -r '.spec.hostPath.path // ""' 2>/dev/null || true)
  if [ "$_cap" = "200Mi" ] && [ "$_rwo" = "true" ] && [ "$_sc" = "manual" ] && [ "$_reclaim" = "Retain" ] && [ "$_hpath" = "/srv/k8s-pv/ledger" ]; then
    c1_pass=true
    c1_msg="PV ledger-pv matches 200Mi, ReadWriteOnce, storageClassName=manual, Retain, and hostPath=/srv/k8s-pv/ledger."
    score=$((score + 25))
  else
    c1_msg="PV spec mismatch: cap=${_cap:-none}, rwo=${_rwo}, sc=${_sc:-none}, reclaim=${_reclaim:-none}, hostPath=${_hpath:-none}."
  fi
fi

# Check 2 (25 pts): PVC ledger-pvc in finance is Bound specifically to ledger-pv with storageClassName=manual
c2_pass=false
c2_msg="PersistentVolumeClaim ledger-pvc not found in namespace finance."
if [ -n "$_pvc_json" ]; then
  _pvc_phase=$(printf '%s' "$_pvc_json" | jq -r '.status.phase // ""' 2>/dev/null || true)
  _pvc_vol=$(printf '%s' "$_pvc_json" | jq -r '.spec.volumeName // ""' 2>/dev/null || true)
  _pvc_sc=$(printf '%s' "$_pvc_json" | jq -r '.spec.storageClassName // ""' 2>/dev/null || true)
  _pvc_rwo=$(printf '%s' "$_pvc_json" | jq -r 'any(.spec.accessModes[]?; . == "ReadWriteOnce")' 2>/dev/null || echo "false")
  if [ "$_pvc_phase" = "Bound" ] && [ "$_pvc_vol" = "ledger-pv" ] && [ "$_pvc_sc" = "manual" ] && [ "$_pvc_rwo" = "true" ]; then
    c2_pass=true
    c2_msg="PVC ledger-pvc in finance is Bound to ledger-pv (storageClassName=manual, ReadWriteOnce)."
    score=$((score + 25))
  else
    c2_msg="PVC mismatch: phase=${_pvc_phase:-unknown}, volume=${_pvc_vol:-none}, sc=${_pvc_sc:-none}, rwo=${_pvc_rwo}."
  fi
fi

# Check 3 (25 pts): Deployment ledger-web mounts ledger-pvc at /usr/share/nginx/html with nginx:1.27-alpine (Never) and Ready >= 1
c3_pass=false
c3_msg="Deployment ledger-web not found in namespace finance."
if [ -n "$_dep_json" ]; then
  _img_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _vol_name=$(printf '%s' "$_dep_json" | jq -r 'first((.spec.template.spec.volumes // [])[] | select(.persistentVolumeClaim.claimName == "ledger-pvc") | .name) // empty' 2>/dev/null || true)
  _mnt_ok="false"
  if [ -n "$_vol_name" ]; then
    _mnt_ok=$(printf '%s' "$_dep_json" | jq -r --arg v "$_vol_name" 'any(.spec.template.spec.containers[]?; any(.volumeMounts[]?; .name == $v and .mountPath == "/usr/share/nginx/html"))' 2>/dev/null || echo "false")
  fi
  _ready=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  if [ "$_img_ok" = "true" ] && [ "$_mnt_ok" = "true" ] && [ "$_ready" -ge 1 ] 2>/dev/null; then
    c3_pass=true
    c3_msg="Deployment ledger-web mounts ledger-pvc at /usr/share/nginx/html with nginx:1.27-alpine and ${_ready} Ready replica(s)."
    score=$((score + 25))
  else
    c3_msg="Deployment mismatch: img_ok=${_img_ok}, pvc_mount=${_mnt_ok}, readyReplicas=${_ready}."
  fi
fi

# Check 4 (25 pts): Live HTTP 200 to ledger-web Pod serves pre-staged /srv/k8s-pv/ledger/index.html
c4_pass=false
c4_msg="Live HTTP request to ledger-web Pod did not return HTTP 200 with pre-staged Ledger Archive index.html."
if [ -n "$_dep_json" ] && [ "$c3_pass" = "true" ]; then
  _sel=$(printf '%s' "$_dep_json" | jq -r '(.spec.selector.matchLabels // {}) | to_entries | map("\(.key)=\(.value)") | join(",")' 2>/dev/null || true)
  _pod_ip=""
  if [ -n "$_sel" ]; then
    _pod_ip=$(kubectl get pods -n finance -l "$_sel" -o json 2>/dev/null \
      | jq -r 'first(.items[] | select(.status.phase == "Running" and any(.status.conditions[]?; .type == "Ready" and .status == "True") and (.status.podIP // "") != "") | .status.podIP) // empty' 2>/dev/null || true)
  fi
  _http_code="000"
  _body=""
  if [ -n "$_pod_ip" ]; then
    _body=$(curl -fsS --max-time 4 "http://${_pod_ip}:80/" 2>/dev/null | tr -d '\r\n' || true)
    _http_code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 4 "http://${_pod_ip}:80/" 2>/dev/null || echo "000")
  fi
  if [ "$_http_code" = "200" ] && [ -f /srv/k8s-pv/ledger/index.html ] && printf '%s' "$_body" | grep -q 'Ledger Archive v2026'; then
    c4_pass=true
    c4_msg="Pod IP ${_pod_ip}:80 returned HTTP 200 serving pre-staged 'Ledger Archive v2026'."
    score=$((score + 25))
  else
    c4_msg="Live HTTP check failed: pod_ip=${_pod_ip:-none}, http_code=${_http_code}, body=${_body:-empty}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Static PV ledger-pv (200Mi, Retain, manual, hostPath)","passed":%s,"weight":25,"message":"%s"},{"name":"PVC ledger-pvc Bound to ledger-pv in finance","passed":%s,"weight":25,"message":"%s"},{"name":"Deployment ledger-web mounts PVC & Ready","passed":%s,"weight":25,"message":"%s"},{"name":"Live HTTP 200 serves pre-staged index.html","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
