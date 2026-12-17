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

_pvc_json=$(kubectl get pvc backup-pvc -n backups -o json 2>/dev/null || true)
_cj_json=$(kubectl get cronjob nightly-backup -n backups -o json 2>/dev/null || true)

# Check 1 (25 pts): PVC backup-pvc exists in namespace backups with 100Mi ReadWriteOnce
c1_pass=false
c1_msg="PersistentVolumeClaim backup-pvc not found in namespace backups."
if [ -n "$_pvc_json" ]; then
  _rwo=$(printf '%s' "$_pvc_json" | jq -r 'any(.spec.accessModes[]?; . == "ReadWriteOnce")' 2>/dev/null || echo "false")
  _req=$(printf '%s' "$_pvc_json" | jq -r '.spec.resources.requests.storage // ""' 2>/dev/null || true)
  _sc=$(printf '%s' "$_pvc_json" | jq -r '.spec.storageClassName // "local-path"' 2>/dev/null || true)
  if [ "$_rwo" = "true" ] && [ "$_req" = "100Mi" ] && { [ -z "$_sc" ] || [ "$_sc" = "local-path" ]; }; then
    c1_pass=true
    c1_msg="PVC backup-pvc requests 100Mi ReadWriteOnce using local-path StorageClass."
    score=$((score + 25))
  else
    c1_msg="PVC spec mismatch: rwo=${_rwo}, storage=${_req:-none}, storageClass=${_sc:-default}."
  fi
fi

# Check 2 (25 pts): CronJob nightly-backup spec matches schedule, concurrencyPolicy, history limit, backoffLimit, busybox:1.36, PVC mount at /data
c2_pass=false
c2_msg="CronJob nightly-backup not found in namespace backups."
if [ -n "$_cj_json" ]; then
  _sched=$(printf '%s' "$_cj_json" | jq -r '.spec.schedule // ""' 2>/dev/null || true)
  _conc=$(printf '%s' "$_cj_json" | jq -r '.spec.concurrencyPolicy // ""' 2>/dev/null || true)
  _hist=$(printf '%s' "$_cj_json" | jq -r '.spec.successfulJobsHistoryLimit // -1' 2>/dev/null || echo "-1")
  _backoff=$(printf '%s' "$_cj_json" | jq -r '.spec.jobTemplate.spec.backoffLimit // -1' 2>/dev/null || echo "-1")
  _img_ok=$(printf '%s' "$_cj_json" | jq -r 'any(.spec.jobTemplate.spec.template.spec.containers[]?; (.image | test("busybox:1\\.36$")) and .imagePullPolicy == "Never")' 2>/dev/null || echo "false")
  _pvc_vol=$(printf '%s' "$_cj_json" | jq -r 'first((.spec.jobTemplate.spec.template.spec.volumes // [])[] | select(.persistentVolumeClaim.claimName == "backup-pvc") | .name) // empty' 2>/dev/null || true)
  _mnt_ok="false"
  if [ -n "$_pvc_vol" ]; then
    _mnt_ok=$(printf '%s' "$_cj_json" | jq -r --arg v "$_pvc_vol" 'any(.spec.jobTemplate.spec.template.spec.containers[]?; any(.volumeMounts[]?; .name == $v and .mountPath == "/data"))' 2>/dev/null || echo "false")
  fi
  if [ "$_sched" = "*/15 * * * *" ] && [ "$_conc" = "Forbid" ] && [ "$_hist" = "3" ] && [ "$_backoff" = "2" ] && [ "$_img_ok" = "true" ] && [ "$_mnt_ok" = "true" ]; then
    c2_pass=true
    c2_msg="CronJob nightly-backup configured with schedule '*/15 * * * *', Forbid, history=3, backoffLimit=2, busybox:1.36, and backup-pvc at /data."
    score=$((score + 25))
  else
    c2_msg="CronJob spec mismatch: sched='${_sched}', conc='${_conc}', hist=${_hist}, backoff=${_backoff}, img_ok=${_img_ok}, pvc_mount=${_mnt_ok}."
  fi
fi

# Check 3 (25 pts): Trigger real Job from cronjob/nightly-backup and wait for Complete
c3_pass=false
c3_msg="Could not trigger and complete a Job from cronjob/nightly-backup."
_job_name="verify-backup-$$"
if [ -n "$_cj_json" ]; then
  kubectl delete job "$_job_name" -n backups --ignore-not-found >/dev/null 2>&1 || true
  if kubectl create job "$_job_name" --from=cronjob/nightly-backup -n backups >/dev/null 2>&1; then
    if kubectl wait --for=condition=complete "job/${_job_name}" -n backups --timeout=45s >/dev/null 2>&1; then
      c3_pass=true
      c3_msg="Triggered job/${_job_name} from cronjob/nightly-backup and verified condition=Complete."
      score=$((score + 25))
    else
      _jstat=$(kubectl get job "$_job_name" -n backups -o jsonpath='{.status.conditions[0].type}:{.status.conditions[0].reason}' 2>/dev/null || true)
      c3_msg="Triggered job/${_job_name} did not complete within 45s (status=${_jstat:-pending})."
    fi
    kubectl delete job "$_job_name" -n backups --ignore-not-found >/dev/null 2>&1 || true
  else
    c3_msg="kubectl create job --from=cronjob/nightly-backup failed."
  fi
fi

# Check 4 (25 pts): PVC backup-pvc is Bound and /data/backup.ok exists on the bound PV
c4_pass=false
c4_msg="PVC backup-pvc is not Bound or /data/backup.ok was not written to persistent storage."
if [ -n "$_pvc_json" ]; then
  _pvc_now=$(kubectl get pvc backup-pvc -n backups -o json 2>/dev/null || true)
  _phase=$(printf '%s' "$_pvc_now" | jq -r '.status.phase // ""' 2>/dev/null || true)
  _pv_name=$(printf '%s' "$_pvc_now" | jq -r '.spec.volumeName // ""' 2>/dev/null || true)
  _pv_path=""
  if [ -n "$_pv_name" ]; then
    _pv_path=$(kubectl get pv "$_pv_name" -o json 2>/dev/null | jq -r '.spec.hostPath.path // .spec.local.path // ""' 2>/dev/null || true)
  fi
  if [ "$_phase" = "Bound" ] && [ -n "$_pv_path" ] && [ -s "${_pv_path}/backup.ok" ]; then
    c4_pass=true
    c4_msg="PVC backup-pvc is Bound to PV '${_pv_name}' and /data/backup.ok persisted on disk."
    score=$((score + 25))
  else
    c4_msg="PVC/data check failed: phase=${_phase:-unknown}, pv=${_pv_name:-none}, file_present=$([ -n "$_pv_path" ] && [ -s "${_pv_path}/backup.ok" ] && echo true || echo false)."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"PVC backup-pvc (100Mi, ReadWriteOnce)","passed":%s,"weight":25,"message":"%s"},{"name":"CronJob nightly-backup spec & PVC mount","passed":%s,"weight":25,"message":"%s"},{"name":"Manual Job from CronJob reaches Complete","passed":%s,"weight":25,"message":"%s"},{"name":"PVC Bound & /data/backup.ok persisted","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
