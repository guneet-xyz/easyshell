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

# Check 1 (25 pts): ConfigMap app-config and Secret db-creds exist with exact key/values
c1_pass=false
c1_msg="ConfigMap app-config or Secret db-creds missing/incorrect in namespace config-lab."
_cm_env=$(kubectl get configmap app-config -n config-lab -o jsonpath='{.data.APP_ENV}' 2>/dev/null || true)
_cm_log=$(kubectl get configmap app-config -n config-lab -o jsonpath='{.data.LOG_LEVEL}' 2>/dev/null || true)
_sec_user=$(kubectl get secret db-creds -n config-lab -o jsonpath='{.data.DB_USER}' 2>/dev/null | base64 -d 2>/dev/null || true)
_sec_pass=$(kubectl get secret db-creds -n config-lab -o jsonpath='{.data.DB_PASS}' 2>/dev/null | base64 -d 2>/dev/null || true)
if [ "$_cm_env" = "production" ] && [ "$_cm_log" = "info" ] && [ "$_sec_user" = "appuser" ] && [ "$_sec_pass" = "s3cr3t-k8s" ]; then
  c1_pass=true
  c1_msg="ConfigMap app-config and Secret db-creds verified in namespace config-lab."
  score=$((score + 25))
else
  c1_msg="Config/Secret mismatch: APP_ENV=${_cm_env:-unset}, LOG_LEVEL=${_cm_log:-unset}, DB_USER=${_sec_user:-unset}, DB_PASS_ok=$([ "$_sec_pass" = "s3cr3t-k8s" ] && echo true || echo false)."
fi

# Locate Pod config-demo (or running Pod from Deployment config-demo)
_pod_name=""
_pod_json=$(kubectl get pod config-demo -n config-lab -o json 2>/dev/null || true)
if [ -n "$_pod_json" ]; then
  _pod_name="config-demo"
else
  _dep_sel=$(kubectl get deployment config-demo -n config-lab -o json 2>/dev/null | jq -r '.spec.selector.matchLabels | to_entries | map("\(.key)=\(.value)") | join(",")' 2>/dev/null || true)
  if [ -n "$_dep_sel" ]; then
    _pod_name=$(kubectl get pods -n config-lab -l "$_dep_sel" -o json 2>/dev/null | jq -r 'first(.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running") | .metadata.name) // empty' 2>/dev/null || true)
    if [ -n "$_pod_name" ]; then
      _pod_json=$(kubectl get pod "$_pod_name" -n config-lab -o json 2>/dev/null || true)
    fi
  fi
fi

# Check 2 (25 pts): Running Pod config-demo uses envFrom(app-config) & mounts db-creds readOnly at /etc/db-creds with defaultMode 0400 (256)
c2_pass=false
c2_msg="Running Pod/Deployment config-demo not found or missing envFrom / read-only 0400 Secret mount."
if [ -n "$_pod_json" ]; then
  _ready=$(printf '%s' "$_pod_json" | jq -r '.status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true)' 2>/dev/null || echo "false")
  _img_ok=$(printf '%s' "$_pod_json" | jq -r 'any(.spec.containers[]?; (.image | test("busybox:1\\.36$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _envfrom_ok=$(printf '%s' "$_pod_json" | jq -r 'any(.spec.containers[]?; any((.envFrom // [])[]; .configMapRef.name == "app-config"))' 2>/dev/null || echo "false")
  _vol_name=$(printf '%s' "$_pod_json" | jq -r '
    first((.spec.volumes // [])[] |
      select(
        (.secret.secretName == "db-creds" and .secret.defaultMode == 256) or
        (.projected != null and .projected.defaultMode == 256 and any((.projected.sources // [])[]; .secret.name == "db-creds"))
      ) | .name
    ) // empty
  ' 2>/dev/null || true)
  _mnt_ro="false"
  if [ -n "$_vol_name" ]; then
    _mnt_ro=$(printf '%s' "$_pod_json" | jq -r --arg v "$_vol_name" 'any(.spec.containers[]?; any((.volumeMounts // [])[]; .name == $v and .mountPath == "/etc/db-creds" and .readOnly == true))' 2>/dev/null || echo "false")
  fi
  if [ "$_ready" = "true" ] && [ "$_img_ok" = "true" ] && [ "$_envfrom_ok" = "true" ] && [ "$_mnt_ro" = "true" ]; then
    c2_pass=true
    c2_msg="Pod ${_pod_name} is Running/Ready with envFrom(app-config) and readOnly 0400 Secret mount at /etc/db-creds."
    score=$((score + 25))
  else
    c2_msg="Pod spec mismatch: ready=${_ready}, img_ok=${_img_ok}, envFrom=${_envfrom_ok}, vol_0400=${_vol_name:-none}, mount_ro=${_mnt_ro}."
  fi
fi

# Check 3 (25 pts): Live container environment contains APP_ENV=production and LOG_LEVEL=info
c3_pass=false
c3_msg="Container environment does not expose APP_ENV=production and LOG_LEVEL=info."
if [ -n "$_pod_name" ] && [ -n "$_pod_json" ]; then
  _live_env=$(kubectl exec -n config-lab "$_pod_name" -- sh -c 'printf "%s|%s" "${APP_ENV:-}" "${LOG_LEVEL:-}"' 2>/dev/null || true)
  if [ "$_live_env" = "production|info" ]; then
    c3_pass=true
    c3_msg="Verified live env vars inside ${_pod_name}: APP_ENV=production, LOG_LEVEL=info."
    score=$((score + 25))
  else
    c3_msg="Live env mismatch inside ${_pod_name}: got '${_live_env:-empty}'."
  fi
fi

# Check 4 (25 pts): Live /etc/db-creds/DB_USER & DB_PASS values, 0400 permissions, and read-only mount
c4_pass=false
c4_msg="Secret files at /etc/db-creds failed value, mode 400, or read-only verification."
if [ -n "$_pod_name" ] && [ -n "$_pod_json" ]; then
  _f_user=$(kubectl exec -n config-lab "$_pod_name" -- cat /etc/db-creds/DB_USER 2>/dev/null || true)
  _f_pass=$(kubectl exec -n config-lab "$_pod_name" -- cat /etc/db-creds/DB_PASS 2>/dev/null || true)
  _m_user=$(kubectl exec -n config-lab "$_pod_name" -- stat -L -c '%a' /etc/db-creds/DB_USER 2>/dev/null || true)
  _m_pass=$(kubectl exec -n config-lab "$_pod_name" -- stat -L -c '%a' /etc/db-creds/DB_PASS 2>/dev/null || true)
  _ro_ok=false
  if ! kubectl exec -n config-lab "$_pod_name" -- sh -c 'touch /etc/db-creds/.write-check 2>/dev/null' >/dev/null 2>&1; then
    _ro_ok=true
  fi
  if [ "$_f_user" = "appuser" ] && [ "$_f_pass" = "s3cr3t-k8s" ] && [ "$_m_user" = "400" ] && [ "$_m_pass" = "400" ] && [ "$_ro_ok" = "true" ]; then
    c4_pass=true
    c4_msg="Verified /etc/db-creds/{DB_USER,DB_PASS} contents, mode 400, and read-only enforcement."
    score=$((score + 25))
  else
    c4_msg="Secret file check failed: user_ok=$([ "$_f_user" = "appuser" ] && echo true || echo false), pass_ok=$([ "$_f_pass" = "s3cr3t-k8s" ] && echo true || echo false), modes=${_m_user:-?}/${_m_pass:-?}, ro=${_ro_ok}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"ConfigMap app-config & Secret db-creds created","passed":%s,"weight":25,"message":"%s"},{"name":"config-demo uses envFrom & readOnly 0400 volume","passed":%s,"weight":25,"message":"%s"},{"name":"Live container env has APP_ENV & LOG_LEVEL","passed":%s,"weight":25,"message":"%s"},{"name":"Live /etc/db-creds files, mode 400 & read-only","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
