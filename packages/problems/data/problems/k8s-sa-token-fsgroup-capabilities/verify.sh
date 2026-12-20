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

# Check 1 (25 pts): ServiceAccount edge-sa has automountServiceAccountToken: false and no token mounted in edge-pod
c1_pass=false
c1_msg="ServiceAccount edge-sa missing, automountServiceAccountToken not false, or token still mounted."
_sa_json=$(kubectl get serviceaccount edge-sa -n hardened -o json 2>/dev/null || true)
_pod_json=$(kubectl get pod edge-pod -n hardened -o json 2>/dev/null || true)
if [ -n "$_sa_json" ]; then
  _sa_automount=$(printf '%s' "$_sa_json" | jq -r '.automountServiceAccountToken' 2>/dev/null || echo "null")
  _pod_automount="null"
  _pod_running="false"
  if [ -n "$_pod_json" ]; then
    _pod_automount=$(printf '%s' "$_pod_json" | jq -r '.spec.automountServiceAccountToken // "null"' 2>/dev/null || echo "null")
    _pod_running=$(printf '%s' "$_pod_json" | jq -r '.status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true)' 2>/dev/null || echo "false")
  fi
  _token_absent=false
  if [ "$_pod_running" = "true" ]; then
    if kubectl exec -n hardened edge-pod -- sh -c '[ ! -e /var/run/secrets/kubernetes.io/serviceaccount/token ]' >/dev/null 2>&1; then
      _token_absent=true
    fi
  fi
  if [ "$_sa_automount" = "false" ] && [ "$_pod_automount" != "true" ] && [ "$_token_absent" = "true" ]; then
    c1_pass=true
    c1_msg="ServiceAccount edge-sa disables token automount and no SA token exists inside edge-pod."
    score=$((score + 25))
  else
    c1_msg="SA token check failed: sa_automount=${_sa_automount}, pod_automount=${_pod_automount}, token_absent=${_token_absent}."
  fi
fi

# Check 2 (25 pts): Pod edge-pod spec (Running/Ready, edge-sa, preloaded image, fsGroup 2000 + emptyDir /data, runAsUser 1000, drop ALL + add NET_BIND_SERVICE)
c2_pass=false
c2_msg="Pod edge-pod missing or spec does not meet securityContext, volume, or image requirements."
if [ -n "$_pod_json" ]; then
  _spec_ok=$(printf '%s' "$_pod_json" | jq -r '
    (.status.phase == "Running") and
    all(.status.containerStatuses[]?; .ready == true) and
    (.spec.serviceAccountName == "edge-sa") and
    ((.spec.securityContext.fsGroup // 0) == 2000) and
    (
      [(.spec.volumes // [])[] | select(.emptyDir != null) | .name] as $emptydirs |
      any(.spec.containers[]?;
        (.image | test("(alpine:3\\.21|busybox:1\\.36)$")) and
        (.imagePullPolicy == "Never") and
        any((.volumeMounts // [])[]; (.mountPath == "/data") and (.name as $n | $emptydirs | index($n) != null)) and
        any((.securityContext.capabilities.drop // [])[]; (. | ascii_upcase) == "ALL") and
        any((.securityContext.capabilities.add // [])[]; (. | ascii_upcase) == "NET_BIND_SERVICE" or (. | ascii_upcase) == "CAP_NET_BIND_SERVICE")
      )
    ) and
    (
      (.spec.securityContext.runAsUser // 0) as $pod_uid |
      any(.spec.containers[]?; ((.securityContext.runAsUser // $pod_uid) == 1000))
    )
  ' 2>/dev/null || echo "false")
  if [ "$_spec_ok" = "true" ]; then
    c2_pass=true
    c2_msg="Pod edge-pod spec verified: edge-sa, fsGroup=2000, emptyDir /data, runAsUser=1000, drop ALL + add NET_BIND_SERVICE."
    score=$((score + 25))
  else
    c2_msg="Pod edge-pod spec mismatch (verify Running/Ready, edge-sa, fsGroup=2000, emptyDir /data, runAsUser=1000, drop ALL, add NET_BIND_SERVICE)."
  fi
fi

# Check 3 (25 pts): Live runtime exec confirms UID 1000 and /data group ownership 2000 (fsGroup applied)
c3_pass=false
c3_msg="Live runtime exec did not confirm UID 1000 and /data group ownership 2000."
if [ -n "$_pod_json" ]; then
  _uid=$(kubectl exec -n hardened edge-pod -- id -u 2>/dev/null | tr -d '\r\n ' || true)
  _data_gid=$(kubectl exec -n hardened edge-pod -- stat -c '%g' /data 2>/dev/null | tr -d '\r\n ' || true)
  _probe_gid=$(kubectl exec -n hardened edge-pod -- sh -c 'f=/data/.es-fsgroup-probe; : > "$f" && g=$(stat -c "%g" "$f") && rm -f "$f" && printf "%s" "$g"' 2>/dev/null | tr -d '\r\n ' || true)
  if [ "$_uid" = "1000" ] && [ "$_data_gid" = "2000" ] && [ "$_probe_gid" = "2000" ]; then
    c3_pass=true
    c3_msg="Live exec confirmed id -u == 1000, /data GID == 2000, and new files in /data inherit GID 2000."
    score=$((score + 25))
  else
    c3_msg="Runtime UID/fsGroup mismatch: uid=${_uid:-?}, data_gid=${_data_gid:-?}, file_gid=${_probe_gid:-?}."
  fi
fi

# Check 4 (25 pts): Live kernel capability bounding set in /proc/1/status is strictly CAP_NET_BIND_SERVICE (0x400)
c4_pass=false
c4_msg="Live capability check failed: kernel CapBnd is not strictly CAP_NET_BIND_SERVICE (0x400)."
if [ -n "$_pod_json" ]; then
  _cap_eff=$(kubectl exec -n hardened edge-pod -- awk '/^CapEff:/{print $2}' /proc/1/status 2>/dev/null | tr -d '\r\n ' || true)
  _cap_bnd=$(kubectl exec -n hardened edge-pod -- awk '/^CapBnd:/{print $2}' /proc/1/status 2>/dev/null | tr -d '\r\n ' || true)
  _cap_bnd_ok=false
  _cap_eff_ok=false
  if [ -n "$_cap_bnd" ]; then
    _bnd_val=$(printf '%d' "0x${_cap_bnd}" 2>/dev/null || echo "-1")
    if [ "$_bnd_val" -eq 1024 ]; then
      _cap_bnd_ok=true
    fi
  fi
  if [ -n "$_cap_eff" ]; then
    _eff_val=$(printf '%d' "0x${_cap_eff}" 2>/dev/null || echo "-1")
    if [ "$_eff_val" -eq 0 ] || [ "$_eff_val" -eq 1024 ]; then
      _cap_eff_ok=true
    fi
  fi
  if [ "$_cap_bnd_ok" = "true" ] && [ "$_cap_eff_ok" = "true" ]; then
    c4_pass=true
    c4_msg="Live /proc/1/status verified CapBnd=0x${_cap_bnd} (CAP_NET_BIND_SERVICE only) and CapEff=0x${_cap_eff}."
    score=$((score + 25))
  else
    c4_msg="Capability mask mismatch: CapBnd=${_cap_bnd:-?} (expected 0000000000000400), CapEff=${_cap_eff:-?}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"SA edge-sa disables token automount (absent in Pod)","passed":%s,"weight":25,"message":"%s"},{"name":"Pod edge-pod securityContext & emptyDir /data spec","passed":%s,"weight":25,"message":"%s"},{"name":"Live exec UID 1000 & /data fsGroup 2000","passed":%s,"weight":25,"message":"%s"},{"name":"Live kernel capabilities CAP_NET_BIND_SERVICE (0x400)","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
