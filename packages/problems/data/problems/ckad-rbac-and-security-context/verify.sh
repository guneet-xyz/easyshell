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

# Check 1 (25 pts): ServiceAccount auditor-sa, Role pod-reader, and RoleBinding auditor-binding exist in namespace audit
c1_pass=false
c1_msg="ServiceAccount auditor-sa, Role pod-reader, or RoleBinding auditor-binding missing in namespace audit."
_sa_ok=false
_role_ok=false
_rb_ok=false
kubectl get serviceaccount auditor-sa -n audit >/dev/null 2>&1 && _sa_ok=true
kubectl get role pod-reader -n audit >/dev/null 2>&1 && _role_ok=true
_rb_json=$(kubectl get rolebinding auditor-binding -n audit -o json 2>/dev/null || true)
if [ -n "$_rb_json" ]; then
  _rb_ok=$(printf '%s' "$_rb_json" | jq -r '.roleRef.kind == "Role" and .roleRef.name == "pod-reader" and any((.subjects // [])[]; .kind == "ServiceAccount" and .name == "auditor-sa" and ((.namespace // "audit") == "audit"))' 2>/dev/null || echo "false")
fi
if [ "$_sa_ok" = "true" ] && [ "$_role_ok" = "true" ] && [ "$_rb_ok" = "true" ]; then
  c1_pass=true
  c1_msg="ServiceAccount auditor-sa, Role pod-reader, and RoleBinding auditor-binding exist in namespace audit."
  score=$((score + 25))
else
  c1_msg="RBAC objects mismatch: sa=${_sa_ok}, role=${_role_ok}, binding=${_rb_ok}."
fi

# Check 2 (25 pts): kubectl auth can-i enforces exact least-privilege permissions (allow get/list/watch pods+configmaps, deny secrets & delete/create)
c2_pass=false
c2_msg="RBAC authorization check via kubectl auth can-i failed."
_as="system:serviceaccount:audit:auditor-sa"
_can_get_pods=$(kubectl auth can-i get pods -n audit --as="$_as" 2>/dev/null || true)
_can_list_pods=$(kubectl auth can-i list pods -n audit --as="$_as" 2>/dev/null || true)
_can_watch_pods=$(kubectl auth can-i watch pods -n audit --as="$_as" 2>/dev/null || true)
_can_get_cm=$(kubectl auth can-i get configmaps -n audit --as="$_as" 2>/dev/null || true)
_can_list_cm=$(kubectl auth can-i list configmaps -n audit --as="$_as" 2>/dev/null || true)
_can_watch_cm=$(kubectl auth can-i watch configmaps -n audit --as="$_as" 2>/dev/null || true)
_can_get_sec=$(kubectl auth can-i get secrets -n audit --as="$_as" 2>/dev/null || true)
_can_del_pods=$(kubectl auth can-i delete pods -n audit --as="$_as" 2>/dev/null || true)
_can_crt_pods=$(kubectl auth can-i create pods -n audit --as="$_as" 2>/dev/null || true)

if [ "$_can_get_pods" = "yes" ] && [ "$_can_list_pods" = "yes" ] && [ "$_can_watch_pods" = "yes" ] && \
   [ "$_can_get_cm" = "yes" ] && [ "$_can_list_cm" = "yes" ] && [ "$_can_watch_cm" = "yes" ] && \
   [ "$_can_get_sec" = "no" ] && [ "$_can_del_pods" = "no" ] && [ "$_can_crt_pods" = "no" ]; then
  c2_pass=true
  c2_msg="Verified least-privilege RBAC: pods/configmaps get+list+watch=yes; get secrets, delete/create pods=no."
  score=$((score + 25))
else
  c2_msg="RBAC can-i mismatch: get_pods=${_can_get_pods:-?}, list_cm=${_can_list_cm:-?}, get_secrets=${_can_get_sec:-?}, del_pods=${_can_del_pods:-?}."
fi

# Check 3 (25 pts): Pod auditor-pod Running & Ready with auditor-sa and hardened securityContext
c3_pass=false
c3_msg="Pod auditor-pod not found or missing hardened securityContext fields."
_pod_json=$(kubectl get pod auditor-pod -n audit -o json 2>/dev/null || true)
if [ -n "$_pod_json" ]; then
  _running=$(printf '%s' "$_pod_json" | jq -r '.status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true)' 2>/dev/null || echo "false")
  _sa_name=$(printf '%s' "$_pod_json" | jq -r '.spec.serviceAccountName // ""' 2>/dev/null || true)
  _img_ok=$(printf '%s' "$_pod_json" | jq -r 'any(.spec.containers[]?; (.image | test("busybox:1\\.36$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _sc_ok=$(printf '%s' "$_pod_json" | jq -r '
    (.spec.securityContext // {}) as $psc |
    any(.spec.containers[]?;
      (.securityContext // {}) as $csc |
      (($csc.runAsNonRoot // $psc.runAsNonRoot) == true) and
      (($csc.runAsUser // $psc.runAsUser) == 1000) and
      ($csc.readOnlyRootFilesystem == true) and
      ($csc.allowPrivilegeEscalation == false) and
      any(($csc.capabilities.drop // [])[]; . == "ALL")
    )
  ' 2>/dev/null || echo "false")
  if [ "$_running" = "true" ] && [ "$_sa_name" = "auditor-sa" ] && [ "$_img_ok" = "true" ] && [ "$_sc_ok" = "true" ]; then
    c3_pass=true
    c3_msg="Pod auditor-pod is Running/Ready with auditor-sa, runAsNonRoot, UID 1000, roRootFS, noPrivEsc, and drop ALL."
    score=$((score + 25))
  else
    c3_msg="Pod hardening mismatch: running=${_running}, sa=${_sa_name:-none}, img_ok=${_img_ok}, secCtx_ok=${_sc_ok}."
  fi
fi

# Check 4 (25 pts): Live runtime exec confirms UID 1000 and read-only root filesystem
c4_pass=false
c4_msg="Live container execution did not confirm UID 1000 and read-only root filesystem."
if [ -n "$_pod_json" ] && [ "$c3_pass" = "true" ]; then
  _uid=$(kubectl exec -n audit auditor-pod -- id -u 2>/dev/null | tr -d '\r\n ' || true)
  _ro_fs=false
  if ! kubectl exec -n audit auditor-pod -- sh -c 'touch /ro-verify-test 2>/dev/null' >/dev/null 2>&1; then
    _ro_fs=true
  fi
  if [ "$_uid" = "1000" ] && [ "$_ro_fs" = "true" ]; then
    c4_pass=true
    c4_msg="Live exec inside auditor-pod confirmed id -u == 1000 and read-only root filesystem."
    score=$((score + 25))
  else
    c4_msg="Runtime exec check failed: uid=${_uid:-?}, ro_rootfs=${_ro_fs}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"ServiceAccount, Role & RoleBinding in audit","passed":%s,"weight":25,"message":"%s"},{"name":"Least-privilege kubectl auth can-i checks","passed":%s,"weight":25,"message":"%s"},{"name":"Hardened auditor-pod spec & securityContext","passed":%s,"weight":25,"message":"%s"},{"name":"Live exec UID 1000 & read-only root filesystem","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
