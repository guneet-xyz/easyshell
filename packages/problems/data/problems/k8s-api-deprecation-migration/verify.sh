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

_dep_file="/opt/manifests/migrated/deployment.yaml"
_cj_file="/opt/manifests/migrated/cronjob.yaml"
_pdb_file="/opt/manifests/migrated/pdb.yaml"

# Check 1 (25 pts): Clean migrated YAML files exist under /opt/manifests/migrated/ with stable APIs & zero v1beta1
c1_pass=false
c1_msg="Migrated manifests missing or still contain deprecated beta API versions under /opt/manifests/migrated/."
if [ -f "$_dep_file" ] && [ -f "$_cj_file" ] && [ -f "$_pdb_file" ]; then
  _dep_api=$(grep -Eq '^[[:space:]]*apiVersion:[[:space:]]*apps/v1[[:space:]]*$' "$_dep_file" && echo "true" || echo "false")
  _cj_api=$(grep -Eq '^[[:space:]]*apiVersion:[[:space:]]*batch/v1[[:space:]]*$' "$_cj_file" && echo "true" || echo "false")
  _pdb_api=$(grep -Eq '^[[:space:]]*apiVersion:[[:space:]]*policy/v1[[:space:]]*$' "$_pdb_file" && echo "true" || echo "false")
  _has_beta=$(grep -Eq 'v1beta1' "$_dep_file" "$_cj_file" "$_pdb_file" && echo "true" || echo "false")
  _dry_ok=false
  if kubectl apply --dry-run=server -f "$_dep_file" -f "$_cj_file" -f "$_pdb_file" >/dev/null 2>&1; then
    _dry_ok=true
  fi
  if [ "$_dep_api" = "true" ] && [ "$_cj_api" = "true" ] && [ "$_pdb_api" = "true" ] && [ "$_has_beta" = "false" ] && [ "$_dry_ok" = "true" ]; then
    c1_pass=true
    c1_msg="All 3 migrated YAML manifests use stable APIs (apps/v1, batch/v1, policy/v1) and pass server dry-run."
    score=$((score + 25))
  else
    c1_msg="Manifest check failed: apps/v1=${_dep_api}, batch/v1=${_cj_api}, policy/v1=${_pdb_api}, has_beta=${_has_beta}, dry_run=${_dry_ok}."
  fi
fi

# Check 2 (25 pts): Live Deployment legacy-web in namespace api-migrate is Ready (2/2)
c2_pass=false
c2_msg="Deployment legacy-web not found or not Ready (2/2) in namespace api-migrate."
_dep_json=$(kubectl get deployment.apps legacy-web -n api-migrate -o json 2>/dev/null || true)
if [ -n "$_dep_json" ]; then
  _spec_r=$(printf '%s' "$_dep_json" | jq -r '.spec.replicas // 0' 2>/dev/null || echo "0")
  _ready_r=$(printf '%s' "$_dep_json" | jq -r '.status.readyReplicas // 0' 2>/dev/null || echo "0")
  _upd_r=$(printf '%s' "$_dep_json" | jq -r '.status.updatedReplicas // 0' 2>/dev/null || echo "0")
  _avail_r=$(printf '%s' "$_dep_json" | jq -r '.status.availableReplicas // 0' 2>/dev/null || echo "0")
  _img_ok=$(printf '%s' "$_dep_json" | jq -r 'any(.spec.template.spec.containers[]?; (.image | test("nginx:1\\.27-alpine$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_spec_r" = "2" ] && [ "$_ready_r" = "2" ] && [ "$_upd_r" = "2" ] && [ "$_avail_r" = "2" ] && [ "$_img_ok" = "true" ]; then
    c2_pass=true
    c2_msg="Deployment legacy-web (apps/v1) is Ready with 2/2 nginx:1.27-alpine replicas."
    score=$((score + 25))
  else
    c2_msg="Deployment legacy-web mismatch: spec=${_spec_r}, ready=${_ready_r}, updated=${_upd_r}, avail=${_avail_r}, nginx_ok=${_img_ok}."
  fi
fi

# Check 3 (25 pts): Live CronJob legacy-report in namespace api-migrate exists under batch/v1
c3_pass=false
c3_msg="CronJob legacy-report not found in namespace api-migrate."
_cj_json=$(kubectl get cronjob.batch legacy-report -n api-migrate -o json 2>/dev/null || true)
if [ -n "$_cj_json" ]; then
  _cj_api_live=$(printf '%s' "$_cj_json" | jq -r '.apiVersion // ""' 2>/dev/null || true)
  _cj_sched=$(printf '%s' "$_cj_json" | jq -r '.spec.schedule // ""' 2>/dev/null || true)
  _cj_img=$(printf '%s' "$_cj_json" | jq -r 'any(.spec.jobTemplate.spec.template.spec.containers[]?; (.image | test("busybox:1\\.36$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  if [ "$_cj_api_live" = "batch/v1" ] && [ "$_cj_sched" = "*/5 * * * *" ] && [ "$_cj_img" = "true" ]; then
    c3_pass=true
    c3_msg="CronJob legacy-report (batch/v1) is active with schedule '*/5 * * * *' on busybox:1.36."
    score=$((score + 25))
  else
    c3_msg="CronJob mismatch: apiVersion=${_cj_api_live:-none}, schedule=${_cj_sched:-none}, busybox_ok=${_cj_img}."
  fi
fi

# Check 4 (25 pts): Live PodDisruptionBudget legacy-web-pdb in namespace api-migrate exists under policy/v1
c4_pass=false
c4_msg="PodDisruptionBudget legacy-web-pdb not found in namespace api-migrate."
_pdb_json=$(kubectl get poddisruptionbudget.policy legacy-web-pdb -n api-migrate -o json 2>/dev/null || true)
if [ -n "$_pdb_json" ]; then
  _pdb_api_live=$(printf '%s' "$_pdb_json" | jq -r '.apiVersion // ""' 2>/dev/null || true)
  _pdb_min=$(printf '%s' "$_pdb_json" | jq -r '.spec.minAvailable // ""' 2>/dev/null || true)
  _pdb_sel=$(printf '%s' "$_pdb_json" | jq -r '.spec.selector.matchLabels.app // ""' 2>/dev/null || true)
  if [ "$_pdb_api_live" = "policy/v1" ] && [ "$_pdb_min" = "1" ] && [ "$_pdb_sel" = "legacy-web" ]; then
    c4_pass=true
    c4_msg="PodDisruptionBudget legacy-web-pdb (policy/v1) protects app=legacy-web with minAvailable=1."
    score=$((score + 25))
  else
    c4_msg="PDB mismatch: apiVersion=${_pdb_api_live:-none}, minAvailable=${_pdb_min:-none}, selector.app=${_pdb_sel:-none}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Migrated manifests valid under /opt/manifests/migrated","passed":%s,"weight":25,"message":"%s"},{"name":"Live Deployment legacy-web Ready (2/2)","passed":%s,"weight":25,"message":"%s"},{"name":"Live CronJob legacy-report active (batch/v1)","passed":%s,"weight":25,"message":"%s"},{"name":"Live PDB legacy-web-pdb active (policy/v1)","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
