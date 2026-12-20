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

# Check 1 (25 pts): `kustomize build /opt/kustomize/overlays/prod` renders prod-web (replicas=3, Never), prod-web-svc, and ConfigMap with APP_TIER=prod in kustomize-prod
c1_pass=false
c1_msg="kustomize build /opt/kustomize/overlays/prod failed or did not render expected production overlay manifests."
_rendered_yaml=$(kustomize build /opt/kustomize/overlays/prod 2>/dev/null || true)
if [ -n "$_rendered_yaml" ]; then
  _rendered_json=$(printf '%s\n' "$_rendered_yaml" | kubectl apply --dry-run=client -f - -o json 2>/dev/null || true)
  if [ -n "$_rendered_json" ]; then
    _r_dep_ok=$(printf '%s' "$_rendered_json" | jq -r '
      (if .kind == "List" then .items else [.] end)
      | any(.[]; .kind == "Deployment" and .metadata.name == "prod-web" and .metadata.namespace == "kustomize-prod" and .spec.replicas == 3 and any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never"))
    ' 2>/dev/null || echo "false")
    _r_svc_ok=$(printf '%s' "$_rendered_json" | jq -r '
      (if .kind == "List" then .items else [.] end)
      | any(.[]; .kind == "Service" and .metadata.name == "prod-web-svc" and .metadata.namespace == "kustomize-prod")
    ' 2>/dev/null || echo "false")
    _r_cm_ok=$(printf '%s' "$_rendered_json" | jq -r '
      (if .kind == "List" then .items else [.] end)
      | any(.[]; .kind == "ConfigMap" and .metadata.namespace == "kustomize-prod" and (.metadata.name | startswith("prod-")) and .data.APP_TIER == "prod")
    ' 2>/dev/null || echo "false")
    if [ "$_r_dep_ok" = "true" ] && [ "$_r_svc_ok" = "true" ] && [ "$_r_cm_ok" = "true" ]; then
      c1_pass=true
      c1_msg="kustomize build rendered prod-web (3 replicas, Never), prod-web-svc, and prod-* ConfigMap (APP_TIER=prod) in kustomize-prod."
      score=$((score + 25))
    else
      c1_msg="Rendered overlay mismatch: dep_ok=${_r_dep_ok}, svc_ok=${_r_svc_ok}, cm_ok=${_r_cm_ok}."
    fi
  fi
fi

_dep_json=$(kubectl get deployment prod-web -n kustomize-prod -o json 2>/dev/null || true)

# Check 2 (25 pts): Live Deployment prod-web in kustomize-prod has 3/3 Ready replicas with nginx:1.27-alpine & Never
c2_pass=false
c2_msg="Deployment prod-web not found in namespace kustomize-prod."
if [ -n "$_dep_json" ]; then
  _des=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _rdy=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _img_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_des" = "3" ] && [ "$_rdy" = "3" ] && [ "$_img_ok" = "true" ]; then
    c2_pass=true
    c2_msg="Live Deployment prod-web in kustomize-prod is Ready (3/3) using nginx:1.27-alpine (Never)."
    score=$((score + 25))
  else
    c2_msg="Deployment prod-web mismatch: ready=${_rdy}/${_des}, img_ok=${_img_ok}."
  fi
fi

# Check 3 (25 pts): Generated ConfigMap with APP_TIER=prod exists and prod-web Pod environment has APP_TIER=prod
c3_pass=false
c3_msg="Generated ConfigMap or APP_TIER=prod container environment missing in namespace kustomize-prod."
if [ -n "$_dep_json" ]; then
  _cm_name=$(kubectl get configmaps -n kustomize-prod -o json 2>/dev/null \
    | jq -r 'first(.items[] | select((.metadata.name | startswith("prod-")) and .data.APP_TIER == "prod") | .metadata.name) // empty' 2>/dev/null || true)
  _sel=$(printf '%s' "$_dep_json" | jq -r '(.spec.selector.matchLabels // {}) | to_entries | map("\(.key)=\(.value)") | join(",")' 2>/dev/null || true)
  _pod_name=""
  if [ -n "$_sel" ]; then
    _pod_name=$(kubectl get pods -n kustomize-prod -l "$_sel" -o json 2>/dev/null \
      | jq -r 'first(.items[] | select(.status.phase == "Running" and any(.status.conditions[]?; .type == "Ready" and .status == "True")) | .metadata.name) // empty' 2>/dev/null || true)
  fi
  _env_val=""
  if [ -n "$_pod_name" ]; then
    _env_val=$(kubectl exec -n kustomize-prod "$_pod_name" -- printenv APP_TIER 2>/dev/null | tr -d '\r\n' || true)
  fi
  if [ -n "$_cm_name" ] && [ "$_env_val" = "prod" ]; then
    c3_pass=true
    c3_msg="ConfigMap '${_cm_name}' present in kustomize-prod and pod '${_pod_name}' has APP_TIER=prod."
    score=$((score + 25))
  else
    c3_msg="ConfigMap/env check failed: cm=${_cm_name:-none}, pod=${_pod_name:-none}, APP_TIER=${_env_val:-unset}."
  fi
fi

# Check 4 (25 pts): Live Service prod-web-svc has 3 ready Endpoints and serves HTTP 200
c4_pass=false
c4_msg="Service prod-web-svc in namespace kustomize-prod did not serve HTTP 200 across 3 Endpoints."
_svc_json=$(kubectl get service prod-web-svc -n kustomize-prod -o json 2>/dev/null || true)
_ep_json=$(kubectl get endpoints prod-web-svc -n kustomize-prod -o json 2>/dev/null || true)
if [ -n "$_svc_json" ] && [ -n "$_ep_json" ]; then
  _ep_cnt=$(printf '%s' "$_ep_json" | jq -r '[(.subsets // [])[] | (.addresses // [])[]] | length' 2>/dev/null || echo "0")
  _svc_ip=$(printf '%s' "$_svc_json" | jq -r '.spec.clusterIP // ""' 2>/dev/null || true)
  _http_code="000"
  if [ -n "$_svc_ip" ] && [ "$_svc_ip" != "None" ]; then
    _http_code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 4 "http://${_svc_ip}:80/" 2>/dev/null || echo "000")
  fi
  if [ "$_ep_cnt" = "3" ] && [ "$_http_code" = "200" ]; then
    c4_pass=true
    c4_msg="Service prod-web-svc (${_svc_ip}:80) has 3 ready Endpoints and returned HTTP 200."
    score=$((score + 25))
  else
    c4_msg="Service probe mismatch: endpoints=${_ep_cnt}, svc_ip=${_svc_ip:-none}, http_code=${_http_code}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"kustomize build renders valid prod overlay","passed":%s,"weight":25,"message":"%s"},{"name":"Deployment prod-web Ready (3/3, Never)","passed":%s,"weight":25,"message":"%s"},{"name":"Generated ConfigMap & APP_TIER=prod env","passed":%s,"weight":25,"message":"%s"},{"name":"Service prod-web-svc HTTP 200 (3 Endpoints)","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
