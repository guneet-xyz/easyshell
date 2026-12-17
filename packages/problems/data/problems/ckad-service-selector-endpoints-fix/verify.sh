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

# Check 1 (25 pts): Deployment catalog intact (2/2 ready replicas, labels app=catalog, tier=backend)
c1_pass=false
c1_msg="Deployment catalog in namespace net-lab is missing or altered."
_dep_json=$(kubectl get deployment catalog -n net-lab -o json 2>/dev/null || true)
if [ -n "$_dep_json" ]; then
  _spec_rep=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_rep=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _lbl_ok=$(printf '%s' "$_dep_json" | jq -r '.spec.template.metadata.labels.app == "catalog" and .spec.template.metadata.labels.tier == "backend"' 2>/dev/null || echo "false")
  if [ "$_spec_rep" = "2" ] && [ "$_ready_rep" = "2" ] && [ "$_lbl_ok" = "true" ]; then
    c1_pass=true
    c1_msg="Deployment catalog intact with 2/2 ready replicas (app=catalog, tier=backend)."
    score=$((score + 25))
  else
    c1_msg="Deployment mismatch: ready=${_ready_rep}/${_spec_rep}, labels_ok=${_lbl_ok}."
  fi
fi

# Check 2 (25 pts): ClusterIP Service catalog-svc has 2 Endpoints addresses on port 80
c2_pass=false
c2_msg="ClusterIP Service catalog-svc does not have 2 ready Endpoints on port 80."
_svc1_json=$(kubectl get svc catalog-svc -n net-lab -o json 2>/dev/null || true)
_ep1_json=$(kubectl get endpoints catalog-svc -n net-lab -o json 2>/dev/null || true)
_svc1_ip=""
if [ -n "$_svc1_json" ] && [ -n "$_ep1_json" ]; then
  _svc1_type=$(printf '%s' "$_svc1_json" | jq -r '.spec.type // ""' 2>/dev/null || true)
  _svc1_ip=$(printf '%s' "$_svc1_json" | jq -r '.spec.clusterIP // ""' 2>/dev/null || true)
  _ep1_cnt=$(printf '%s' "$_ep1_json" | jq -r '[.subsets[]? | select(any(.ports[]?; .port == 80)) | .addresses[]?] | length' 2>/dev/null || echo "0")
  if [ "$_svc1_type" = "ClusterIP" ] && [ "$_ep1_cnt" = "2" ]; then
    c2_pass=true
    c2_msg="ClusterIP Service catalog-svc (${_svc1_ip}) has 2 Endpoints addresses on port 80."
    score=$((score + 25))
  else
    c2_msg="catalog-svc mismatch: type=${_svc1_type:-none}, endpoints_port80=${_ep1_cnt}."
  fi
fi

# Check 3 (25 pts): NodePort Service catalog-np has 2 Endpoints addresses on port 80
c3_pass=false
c3_msg="NodePort Service catalog-np does not have 2 ready Endpoints on port 80."
_svc2_json=$(kubectl get svc catalog-np -n net-lab -o json 2>/dev/null || true)
_ep2_json=$(kubectl get endpoints catalog-np -n net-lab -o json 2>/dev/null || true)
_np_port=""
if [ -n "$_svc2_json" ] && [ -n "$_ep2_json" ]; then
  _svc2_type=$(printf '%s' "$_svc2_json" | jq -r '.spec.type // ""' 2>/dev/null || true)
  _np_port=$(printf '%s' "$_svc2_json" | jq -r '.spec.ports[0].nodePort // ""' 2>/dev/null || true)
  _ep2_cnt=$(printf '%s' "$_ep2_json" | jq -r '[.subsets[]? | select(any(.ports[]?; .port == 80)) | .addresses[]?] | length' 2>/dev/null || echo "0")
  if [ "$_svc2_type" = "NodePort" ] && [ -n "$_np_port" ] && [ "$_ep2_cnt" = "2" ]; then
    c3_pass=true
    c3_msg="NodePort Service catalog-np (port ${_np_port}) has 2 Endpoints addresses on port 80."
    score=$((score + 25))
  else
    c3_msg="catalog-np mismatch: type=${_svc2_type:-none}, nodePort=${_np_port:-none}, endpoints_port80=${_ep2_cnt}."
  fi
fi

# Check 4 (25 pts): Live HTTP 200 via BOTH ClusterIP and NodePort (10.250.0.1:<nodePort>)
c4_pass=false
c4_msg="Live HTTP 200 check failed on catalog-svc ClusterIP or catalog-np NodePort."
if [ -n "$_svc1_ip" ] && [ -n "$_np_port" ] && [ "$c2_pass" = "true" ] && [ "$c3_pass" = "true" ]; then
  _c1_code="000"
  _c1_body=""
  _c2_code="000"
  _c2_body=""
  _try=0
  while [ "$_try" -lt 8 ]; do
    _c1_code=$(curl -sS --max-time 3 -o /tmp/verify-178-c1 -w '%{http_code}' "http://${_svc1_ip}:80/" 2>/dev/null || true)
    _c1_code=${_c1_code:-000}
    _c1_body=$(tr -d '\r\n' < /tmp/verify-178-c1 2>/dev/null || true)
    _c2_code=$(curl -sS --max-time 3 -o /tmp/verify-178-c2 -w '%{http_code}' "http://10.250.0.1:${_np_port}/" 2>/dev/null || true)
    _c2_code=${_c2_code:-000}
    _c2_body=$(tr -d '\r\n' < /tmp/verify-178-c2 2>/dev/null || true)
    if [ "$_c1_code" = "200" ] && printf '%s' "$_c1_body" | grep -q 'Catalog Backend OK' && \
       [ "$_c2_code" = "200" ] && printf '%s' "$_c2_body" | grep -q 'Catalog Backend OK'; then
      break
    fi
    sleep 0.5
    _try=$((_try + 1))
  done
  rm -f /tmp/verify-178-c1 /tmp/verify-178-c2
  if [ "$_c1_code" = "200" ] && printf '%s' "$_c1_body" | grep -q 'Catalog Backend OK' && \
     [ "$_c2_code" = "200" ] && printf '%s' "$_c2_body" | grep -q 'Catalog Backend OK'; then
    c4_pass=true
    c4_msg="Verified live HTTP 200 on ClusterIP (${_svc1_ip}:80) and NodePort (10.250.0.1:${_np_port})."
    score=$((score + 25))
  else
    c4_msg="HTTP probe failed: clusterIP=${_c1_code}, nodePort(${_np_port})=${_c2_code}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Deployment catalog intact (2/2 Ready)","passed":%s,"weight":25,"message":"%s"},{"name":"ClusterIP catalog-svc has 2 Endpoints on port 80","passed":%s,"weight":25,"message":"%s"},{"name":"NodePort catalog-np has 2 Endpoints on port 80","passed":%s,"weight":25,"message":"%s"},{"name":"Live HTTP 200 via ClusterIP & NodePort","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
