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

_PROBE_POD="es-verify-dns-probe"
cleanup() {
  kubectl delete pod "$_PROBE_POD" -n stateful-net --ignore-not-found --force --grace-period=0 >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

score=0
max_score=100

# Check 1 (25 pts): Headless Service web-hs in stateful-net with clusterIP: None, port 80, selector app=web-sts
c1_pass=false
c1_msg="Headless Service web-hs missing or misconfigured in namespace stateful-net."
_svc_json=$(kubectl get svc web-hs -n stateful-net -o json 2>/dev/null || true)
if [ -n "$_svc_json" ]; then
  _svc_ok=$(printf '%s' "$_svc_json" | jq -r '
    (.spec.clusterIP == "None") and
    (.spec.selector.app == "web-sts") and
    any((.spec.ports // [])[]; .port == 80)
  ' 2>/dev/null || echo "false")
  if [ "$_svc_ok" = "true" ]; then
    c1_pass=true
    c1_msg="Headless Service web-hs verified (clusterIP=None, selector app=web-sts, port 80)."
    score=$((score + 25))
  else
    _cip=$(printf '%s' "$_svc_json" | jq -r '.spec.clusterIP // "none"' 2>/dev/null || true)
    c1_msg="Service web-hs mismatch: clusterIP=${_cip} (requires None, selector app=web-sts, port 80)."
  fi
fi

# Check 2 (25 pts): StatefulSet web (serviceName: web-hs, replicas: 2, nginx:1.27-alpine) with web-0 and web-1 Ready
c2_pass=false
c2_msg="StatefulSet web or pods web-0/web-1 not Ready in namespace stateful-net."
_sts_json=$(kubectl get statefulset web -n stateful-net -o json 2>/dev/null || true)
_p0_json=$(kubectl get pod web-0 -n stateful-net -o json 2>/dev/null || true)
_p1_json=$(kubectl get pod web-1 -n stateful-net -o json 2>/dev/null || true)
_p0_ip=""
_p1_ip=""
if [ -n "$_sts_json" ] && [ -n "$_p0_json" ] && [ -n "$_p1_json" ]; then
  _sts_ok=$(printf '%s' "$_sts_json" | jq -r '
    (.spec.serviceName == "web-hs") and
    (.spec.replicas == 2) and
    (.spec.selector.matchLabels.app == "web-sts") and
    any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")
  ' 2>/dev/null || echo "false")
  _p0_ok=$(printf '%s' "$_p0_json" | jq -r '.status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true)' 2>/dev/null || echo "false")
  _p1_ok=$(printf '%s' "$_p1_json" | jq -r '.status.phase == "Running" and all(.status.containerStatuses[]?; .ready == true)' 2>/dev/null || echo "false")
  _p0_ip=$(printf '%s' "$_p0_json" | jq -r '.status.podIP // ""' 2>/dev/null || true)
  _p1_ip=$(printf '%s' "$_p1_json" | jq -r '.status.podIP // ""' 2>/dev/null || true)
  if [ "$_sts_ok" = "true" ] && [ "$_p0_ok" = "true" ] && [ "$_p1_ok" = "true" ] && [ -n "$_p0_ip" ] && [ -n "$_p1_ip" ]; then
    c2_pass=true
    c2_msg="StatefulSet web verified: web-0 (${_p0_ip}) and web-1 (${_p1_ip}) are Running and Ready."
    score=$((score + 25))
  else
    c2_msg="StatefulSet/Pod mismatch: sts_ok=${_sts_ok}, web-0=${_p0_ok}, web-1=${_p1_ok}."
  fi
fi

# Check 3 & 4: Launch temporary probe pod in stateful-net if namespace exists and web-0/web-1 are Ready
c3_pass=false
c3_msg="CoreDNS lookup failed for web-0 or web-1 headless FQDNs."
c4_pass=false
c4_msg="Live HTTP 200 check failed for web-0 or web-1 headless FQDNs."

if [ "$c1_pass" = "true" ] && [ "$c2_pass" = "true" ]; then
  cleanup
  if kubectl run "$_PROBE_POD" -n stateful-net \
    --image=busybox:1.36 \
    --image-pull-policy=Never \
    --restart=Never \
    --command -- sleep 120 >/dev/null 2>&1 && \
    kubectl wait --for=condition=Ready "pod/${_PROBE_POD}" -n stateful-net --timeout=25s >/dev/null 2>&1; then

    _fqdn0="web-0.web-hs.stateful-net.svc.cluster.local"
    _fqdn1="web-1.web-hs.stateful-net.svc.cluster.local"

    # Check 3 (25 pts): Live CoreDNS resolution for both pod FQDNs matching exact Pod IPs
    _dns0_ok=false
    _dns1_ok=false
    _try=0
    while [ "$_try" -lt 6 ]; do
      _out0=$(kubectl exec -n stateful-net "$_PROBE_POD" -- nslookup "$_fqdn0" 2>/dev/null || true)
      _out1=$(kubectl exec -n stateful-net "$_PROBE_POD" -- nslookup "$_fqdn1" 2>/dev/null || true)
      if printf '%s' "$_out0" | grep -Fq "$_p0_ip"; then
        _dns0_ok=true
      fi
      if printf '%s' "$_out1" | grep -Fq "$_p1_ip"; then
        _dns1_ok=true
      fi
      if [ "$_dns0_ok" = "true" ] && [ "$_dns1_ok" = "true" ]; then
        break
      fi
      sleep 1
      _try=$((_try + 1))
    done
    if [ "$_dns0_ok" = "true" ] && [ "$_dns1_ok" = "true" ]; then
      c3_pass=true
      c3_msg="CoreDNS resolved ${_fqdn0} (${_p0_ip}) and ${_fqdn1} (${_p1_ip})."
      score=$((score + 25))
    else
      c3_msg="CoreDNS resolution failed: web-0_ok=${_dns0_ok}, web-1_ok=${_dns1_ok}."
    fi

    # Check 4 (25 pts): Live HTTP 200 to both pod FQDNs
    _http0_ok=false
    _http1_ok=false
    _h0=$(kubectl exec -n stateful-net "$_PROBE_POD" -- wget -T 5 -S -O /dev/null "http://${_fqdn0}/" 2>&1 || true)
    _h1=$(kubectl exec -n stateful-net "$_PROBE_POD" -- wget -T 5 -S -O /dev/null "http://${_fqdn1}/" 2>&1 || true)
    if printf '%s' "$_h0" | grep -q 'HTTP/1\.[01] 200'; then
      _http0_ok=true
    fi
    if printf '%s' "$_h1" | grep -q 'HTTP/1\.[01] 200'; then
      _http1_ok=true
    fi
    if [ "$_http0_ok" = "true" ] && [ "$_http1_ok" = "true" ]; then
      c4_pass=true
      c4_msg="Live HTTP 200 verified against both ${_fqdn0} and ${_fqdn1}."
      score=$((score + 25))
    else
      c4_msg="Live HTTP 200 failed: web-0_http200=${_http0_ok}, web-1_http200=${_http1_ok}."
    fi
  else
    c3_msg="Temporary DNS probe pod failed to start in namespace stateful-net."
    c4_msg="Skipped HTTP check because temporary probe pod failed to start."
  fi
  cleanup
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Headless Service web-hs (clusterIP: None)","passed":%s,"weight":25,"message":"%s"},{"name":"StatefulSet web (web-0 & web-1 Ready)","passed":%s,"weight":25,"message":"%s"},{"name":"CoreDNS resolves web-0 & web-1 FQDNs","passed":%s,"weight":25,"message":"%s"},{"name":"Live HTTP 200 to both pod FQDNs","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
