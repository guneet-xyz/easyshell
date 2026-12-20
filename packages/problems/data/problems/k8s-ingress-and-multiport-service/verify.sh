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

# Check 1 (25 pts): Multi-port ClusterIP Service api-svc (http 80->80, metrics 9090->80) + live HTTP on both ports
c1_pass=false
c1_msg="Multi-port ClusterIP Service api-svc missing, misconfigured, or unreachable on ports 80 and 9090."
_api_svc=$(kubectl get svc api-svc -n edge-routing -o json 2>/dev/null || true)
_api_ep=$(kubectl get endpoints api-svc -n edge-routing -o json 2>/dev/null || true)
if [ -n "$_api_svc" ] && [ -n "$_api_ep" ]; then
  _api_spec_ok=$(printf '%s' "$_api_svc" | jq -r '
    (.spec.type == "ClusterIP") and
    (.spec.selector.app == "api") and
    any((.spec.ports // [])[]; .name == "http" and ((.protocol // "TCP") == "TCP") and .port == 80 and (.targetPort == 80)) and
    any((.spec.ports // [])[]; .name == "metrics" and ((.protocol // "TCP") == "TCP") and .port == 9090 and (.targetPort == 80))
  ' 2>/dev/null || echo "false")
  _api_ip=$(printf '%s' "$_api_svc" | jq -r '.spec.clusterIP // ""' 2>/dev/null || true)
  _api_ep_cnt=$(printf '%s' "$_api_ep" | jq -r '[.subsets[]?.addresses[]?] | length' 2>/dev/null || echo "0")
  if [ "$_api_spec_ok" = "true" ] && [ -n "$_api_ip" ] && [ "$_api_ip" != "None" ] && [ "$_api_ep_cnt" -ge 1 ]; then
    _b80=""
    _b9090=""
    _try=0
    while [ "$_try" -lt 8 ]; do
      _b80=$(curl -fsS --max-time 3 "http://${_api_ip}:80/" 2>/dev/null | tr -d '\r\n' || true)
      _b9090=$(curl -fsS --max-time 3 "http://${_api_ip}:9090/" 2>/dev/null | tr -d '\r\n' || true)
      if printf '%s' "$_b80" | grep -q 'API_BACKEND_OK' && printf '%s' "$_b9090" | grep -q 'API_BACKEND_OK'; then
        break
      fi
      sleep 0.5
      _try=$((_try + 1))
    done
    if printf '%s' "$_b80" | grep -q 'API_BACKEND_OK' && printf '%s' "$_b9090" | grep -q 'API_BACKEND_OK'; then
      c1_pass=true
      c1_msg="Multi-port api-svc (${_api_ip}) verified live on :80 (http) and :9090 (metrics)."
      score=$((score + 25))
    else
      c1_msg="api-svc HTTP probe failed: port80='${_b80:-none}', port9090='${_b9090:-none}'."
    fi
  else
    c1_msg="api-svc spec/endpoints mismatch: spec_ok=${_api_spec_ok}, endpoints=${_api_ep_cnt}."
  fi
fi

# Check 2 (25 pts): ClusterIP Service web-svc (80->80) + live HTTP 200
c2_pass=false
c2_msg="ClusterIP Service web-svc missing, misconfigured, or unreachable on port 80."
_web_svc=$(kubectl get svc web-svc -n edge-routing -o json 2>/dev/null || true)
_web_ep=$(kubectl get endpoints web-svc -n edge-routing -o json 2>/dev/null || true)
if [ -n "$_web_svc" ] && [ -n "$_web_ep" ]; then
  _web_spec_ok=$(printf '%s' "$_web_svc" | jq -r '
    (.spec.type == "ClusterIP") and
    (.spec.selector.app == "web") and
    any((.spec.ports // [])[]; ((.protocol // "TCP") == "TCP") and .port == 80 and (.targetPort == 80))
  ' 2>/dev/null || echo "false")
  _web_ip=$(printf '%s' "$_web_svc" | jq -r '.spec.clusterIP // ""' 2>/dev/null || true)
  _web_ep_cnt=$(printf '%s' "$_web_ep" | jq -r '[.subsets[]?.addresses[]?] | length' 2>/dev/null || echo "0")
  if [ "$_web_spec_ok" = "true" ] && [ -n "$_web_ip" ] && [ "$_web_ip" != "None" ] && [ "$_web_ep_cnt" -ge 1 ]; then
    _w80=""
    _try=0
    while [ "$_try" -lt 8 ]; do
      _w80=$(curl -fsS --max-time 3 "http://${_web_ip}:80/" 2>/dev/null | tr -d '\r\n' || true)
      if printf '%s' "$_w80" | grep -q 'WEB_BACKEND_OK'; then
        break
      fi
      sleep 0.5
      _try=$((_try + 1))
    done
    if printf '%s' "$_w80" | grep -q 'WEB_BACKEND_OK'; then
      c2_pass=true
      c2_msg="ClusterIP web-svc (${_web_ip}:80) verified live (WEB_BACKEND_OK)."
      score=$((score + 25))
    else
      c2_msg="web-svc HTTP probe failed: body='${_w80:-none}'."
    fi
  else
    c2_msg="web-svc spec/endpoints mismatch: spec_ok=${_web_spec_ok}, endpoints=${_web_ep_cnt}."
  fi
fi

# Check 3 (25 pts): ExternalName Service legacy-db pointing to db.internal.local
c3_pass=false
c3_msg="ExternalName Service legacy-db missing or does not point to db.internal.local."
_ext_svc=$(kubectl get svc legacy-db -n edge-routing -o json 2>/dev/null || true)
if [ -n "$_ext_svc" ]; then
  _ext_ok=$(printf '%s' "$_ext_svc" | jq -r '
    (.spec.type == "ExternalName") and
    (.spec.externalName == "db.internal.local")
  ' 2>/dev/null || echo "false")
  if [ "$_ext_ok" = "true" ]; then
    c3_pass=true
    c3_msg="ExternalName Service legacy-db verified (externalName=db.internal.local)."
    score=$((score + 25))
  else
    _ext_type=$(printf '%s' "$_ext_svc" | jq -r '.spec.type // "none"' 2>/dev/null || true)
    _ext_name=$(printf '%s' "$_ext_svc" | jq -r '.spec.externalName // "none"' 2>/dev/null || true)
    c3_msg="legacy-db mismatch: type=${_ext_type}, externalName=${_ext_name}."
  fi
fi

# Check 4 (25 pts): networking.k8s.io/v1 Ingress shop-ingress routing shop.easyshell.local /api -> api-svc:80 and /web -> web-svc:80 (Prefix)
c4_pass=false
c4_msg="Ingress shop-ingress missing or host/path/backend spec mismatch in namespace edge-routing."
_ing_json=$(kubectl get ingress.networking.k8s.io shop-ingress -n edge-routing -o json 2>/dev/null || true)
if [ -n "$_ing_json" ]; then
  _ing_ok=$(printf '%s' "$_ing_json" | jq -r '
    (.apiVersion == "networking.k8s.io/v1") and
    any((.spec.rules // [])[];
      (.host == "shop.easyshell.local") and
      any((.http.paths // [])[];
        (.path == "/api") and
        (.pathType == "Prefix") and
        (.backend.service.name == "api-svc") and
        ((.backend.service.port.number == 80) or (.backend.service.port.name == "http"))
      ) and
      any((.http.paths // [])[];
        (.path == "/web") and
        (.pathType == "Prefix") and
        (.backend.service.name == "web-svc") and
        ((.backend.service.port.number == 80) or (.backend.service.port.name == "http"))
      )
    )
  ' 2>/dev/null || echo "false")
  if [ "$_ing_ok" = "true" ]; then
    c4_pass=true
    c4_msg="Ingress shop-ingress verified (shop.easyshell.local Prefix /api->api-svc:80, /web->web-svc:80)."
    score=$((score + 25))
  else
    c4_msg="shop-ingress spec mismatch (requires host shop.easyshell.local, Prefix /api->api-svc:80 & /web->web-svc:80)."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Multi-port api-svc (:80 & :9090 live)","passed":%s,"weight":25,"message":"%s"},{"name":"ClusterIP web-svc (:80 live)","passed":%s,"weight":25,"message":"%s"},{"name":"ExternalName Service legacy-db","passed":%s,"weight":25,"message":"%s"},{"name":"Ingress shop-ingress host/Prefix rules","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
