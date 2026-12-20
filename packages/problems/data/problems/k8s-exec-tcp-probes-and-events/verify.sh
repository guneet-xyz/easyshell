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

_dep_json=$(kubectl get deployment tcp-worker -n probes-lab -o json 2>/dev/null || true)

# Check 1 (25 pts): readinessProbe uses tcpSocket on port 80
c1_pass=false
c1_msg="Deployment tcp-worker readinessProbe is missing or not a tcpSocket probe on port 80."
if [ -n "$_dep_json" ]; then
  _rp_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never" and (.readinessProbe.tcpSocket.port == 80 or .readinessProbe.tcpSocket.port == "80"))' 2>/dev/null || echo "false")
  if [ "$_rp_ok" = "true" ]; then
    c1_pass=true
    c1_msg="readinessProbe uses tcpSocket on port 80 with nginx:1.27-alpine (imagePullPolicy: Never)."
    score=$((score + 25))
  else
    _rp_cur=$(printf '%s' "$_dep_json" | jq -r 'first(.spec.template.spec.containers[]? | "\(.readinessProbe.tcpSocket.port // "none")") // "none"' 2>/dev/null || true)
    c1_msg="readinessProbe tcpSocket port mismatch: got ${_rp_cur:-none} (expected 80)."
  fi
fi

# Check 2 (25 pts): livenessProbe preserves exec checking /tmp/healthy (without mutating/creating it)
c2_pass=false
c2_msg="Deployment tcp-worker livenessProbe is missing or not an exec probe checking /tmp/healthy."
if [ -n "$_dep_json" ]; then
  _lp_cmd=$(printf '%s' "$_dep_json" | jq -r 'first(.spec.template.spec.containers[]? | (.livenessProbe.exec.command // []) | join(" ")) // ""' 2>/dev/null || true)
  _lp_has_path=false
  _lp_mutates=false
  case "$_lp_cmd" in
    *"/tmp/healthy"*) _lp_has_path=true ;;
  esac
  case "$_lp_cmd" in
    *touch*|*">"*|*tee*|*mkdir*|*cp\ *|*mv\ *) _lp_mutates=true ;;
  esac
  if [ -n "$_lp_cmd" ] && [ "$_lp_has_path" = "true" ] && [ "$_lp_mutates" = "false" ]; then
    c2_pass=true
    c2_msg="livenessProbe preserves exec check on /tmp/healthy (${_lp_cmd})."
    score=$((score + 25))
  else
    c2_msg="livenessProbe exec mismatch: cmd='${_lp_cmd:-none}', checks_healthy=${_lp_has_path}, mutates=${_lp_mutates}."
  fi
fi

# Check 3 (25 pts): Pod template declaratively creates /tmp/healthy AND live container contains /tmp/healthy
c3_pass=false
c3_msg="Pod template does not declaratively create /tmp/healthy or live container is missing /tmp/healthy."
_pods_json=$(kubectl get pods -n probes-lab -l app=tcp-worker -o json 2>/dev/null || true)
_pod_name=$(printf '%s' "$_pods_json" | jq -r 'first(.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and .restartCount == 0)) | .metadata.name) // empty' 2>/dev/null || true)
if [ -n "$_dep_json" ]; then
  _decl_ok=$(printf '%s' "$_dep_json" | jq -r '
    .spec.template.spec as $s |
    (
      any($s.containers[]?;
        (([.command[]?, .args[]?] | join(" ")) | contains("/tmp/healthy")) or
        (((.lifecycle.postStart.exec.command // []) | join(" ")) | contains("/tmp/healthy")) or
        any(.volumeMounts[]?; .mountPath == "/tmp" or .mountPath == "/tmp/healthy")
      ) or
      any($s.initContainers[]?;
        (([.command[]?, .args[]?] | join(" ")) | contains("healthy"))
      )
    )
  ' 2>/dev/null || echo "false")
  _live_file=false
  if [ -n "$_pod_name" ]; then
    if kubectl exec -n probes-lab "$_pod_name" -- test -f /tmp/healthy >/dev/null 2>&1; then
      _live_file=true
    fi
  fi
  if [ "$_decl_ok" = "true" ] && [ "$_live_file" = "true" ]; then
    c3_pass=true
    c3_msg="Pod template declaratively creates /tmp/healthy and file exists in live pod ${_pod_name}."
    score=$((score + 25))
  else
    c3_msg="Health marker mismatch: declarative_spec=${_decl_ok}, live_pod=${_pod_name:-none}, file_present=${_live_file}."
  fi
fi

# Check 4 (25 pts): Rollout complete (1/1 Ready), 0 restarts on active Pod, live HTTP 200
c4_pass=false
c4_msg="Deployment tcp-worker is not Ready (1/1) with 0 restarts and live HTTP 200."
if [ -n "$_dep_json" ]; then
  _spec_rep=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_rep=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_rep=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _gen=$(printf '%s' "$_dep_json" | jq -r '.metadata.generation // 0' 2>/dev/null || echo "0")
  _obs=$(printf '%s' "$_dep_json" | jq -r '.status.observedGeneration // -1' 2>/dev/null || echo "-1")
  _pod_ip=$(printf '%s' "$_pods_json" | jq -r 'first(.items[]? | select(.metadata.deletionTimestamp == null and .status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true and .restartCount == 0)) | .status.podIP) // empty' 2>/dev/null || true)
  _bad_cnt=$(printf '%s' "$_pods_json" | jq -r '[.items[]? | select(.metadata.deletionTimestamp == null and (.status.phase != "Running" or any(.status.containerStatuses[]?; .ready != true or .restartCount != 0)))] | length' 2>/dev/null || echo "1")
  _code="000"
  _body=""
  if [ -n "$_pod_ip" ]; then
    _code=$(curl -sS --max-time 4 -o /tmp/verify-188-body -w '%{http_code}' "http://${_pod_ip}:80/" 2>/dev/null || true)
    _code=${_code:-000}
    _body=$(tr -d '\r\n' < /tmp/verify-188-body 2>/dev/null || true)
    rm -f /tmp/verify-188-body
  fi
  if [ "$_spec_rep" -ge 1 ] && [ "$_ready_rep" = "$_spec_rep" ] && [ "$_upd_rep" = "$_spec_rep" ] && [ "$_gen" = "$_obs" ] && [ -n "$_pod_ip" ] && [ "$_bad_cnt" = "0" ] && [ "$_code" = "200" ] && printf '%s' "$_body" | grep -q 'tcp-worker ok'; then
    c4_pass=true
    c4_msg="Active tcp-worker pod (${_pod_ip}) is Ready=True with 0 restarts and returned HTTP 200."
    score=$((score + 25))
  else
    c4_msg="Runtime health mismatch: ready=${_ready_rep}/${_spec_rep}, updated=${_upd_rep}, pod_ip=${_pod_ip:-none}, bad=${_bad_cnt}, code=${_code}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"readinessProbe uses tcpSocket on port 80","passed":%s,"weight":25,"message":"%s"},{"name":"livenessProbe preserves exec check on /tmp/healthy","passed":%s,"weight":25,"message":"%s"},{"name":"Startup declaratively creates /tmp/healthy","passed":%s,"weight":25,"message":"%s"},{"name":"Pod Ready=True (0 restarts) & live HTTP 200","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
