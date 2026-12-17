#!/bin/sh
set -u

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

_qfile="/etc/containers/systemd/edge-proxy.container"
_gen_svc="/run/systemd/generator/edge-proxy.service"

# Check 1 (25 pts): Quadlet /etc/containers/systemd/edge-proxy.container authored and generated into edge-proxy.service
c1_pass=false
c1_msg="Quadlet file /etc/containers/systemd/edge-proxy.container or generated /run/systemd/generator/edge-proxy.service is missing/incomplete."
_q_ctr=false
_q_img=false
_q_port=false
_q_vol=false
_q_inst=false
if [ -f "$_qfile" ]; then
  grep -qE '^[[:space:]]*\[Container\][[:space:]]*$' "$_qfile" 2>/dev/null && _q_ctr=true
  grep -qE '^[[:space:]]*Image[[:space:]]*=.*nginx:1\.27-alpine' "$_qfile" 2>/dev/null && _q_img=true
  grep -qE '^[[:space:]]*PublishPort[[:space:]]*=[[:space:]]*127\.0\.0\.1:8090:80' "$_qfile" 2>/dev/null && _q_port=true
  grep -qE '^[[:space:]]*Volume[[:space:]]*=[[:space:]]*/srv/quadlet-site:/usr/share/nginx/html:ro' "$_qfile" 2>/dev/null && _q_vol=true
  grep -qE '^[[:space:]]*WantedBy[[:space:]]*=.*multi-user\.target' "$_qfile" 2>/dev/null && _q_inst=true
fi
_gen_ok=false
if [ -f "$_gen_svc" ] && [ -L /run/systemd/generator/multi-user.target.wants/edge-proxy.service ]; then
  _gen_ok=true
fi
if [ "$_q_ctr" = "true" ] && [ "$_q_img" = "true" ] && [ "$_q_port" = "true" ] && [ "$_q_vol" = "true" ] && [ "$_q_inst" = "true" ] && [ "$_gen_ok" = "true" ]; then
  c1_pass=true
  c1_msg="Quadlet edge-proxy.container validated and generated /run/systemd/generator/edge-proxy.service."
  score=$((score + 25))
else
  c1_msg="Quadlet check failed: ctr=${_q_ctr}, img=${_q_img}, port=${_q_port}, vol_ro=${_q_vol}, wanted=${_q_inst}, generated=${_gen_ok}."
fi

# Check 2 (25 pts): edge-proxy.service is active under systemd and container edge-proxy is running
c2_pass=false
c2_msg="edge-proxy.service is not active or container edge-proxy is not running."
_svc_state=$(systemctl is-active edge-proxy.service 2>/dev/null || true)
_c_status=$(podman inspect --format '{{.State.Status}}' edge-proxy 2>/dev/null || true)
_c_ro=$(podman inspect edge-proxy 2>/dev/null | jq -r 'any(.[0].Mounts[]?; .Source == "/srv/quadlet-site" and .Destination == "/usr/share/nginx/html" and .RW == false)' 2>/dev/null || echo "false")
if [ "$_svc_state" = "active" ] && [ "$_c_status" = "running" ] && [ "$_c_ro" = "true" ]; then
  c2_pass=true
  c2_msg="edge-proxy.service is active and Podman container edge-proxy is running with read-only mount."
  score=$((score + 25))
else
  c2_msg="Service/container mismatch: systemd=${_svc_state:-inactive}, podman=${_c_status:-missing}, ro_mount=${_c_ro}."
fi

# Check 3 (25 pts): Live HTTP endpoint http://127.0.0.1:8090/ serves /srv/quadlet-site/index.html
c3_pass=false
c3_msg="http://127.0.0.1:8090/ did not return Quadlet Edge Proxy OK."
_body1=$(curl -fsS --max-time 3 http://127.0.0.1:8090/ 2>/dev/null | tr -d '\r\n' || true)
if printf '%s' "$_body1" | grep -q 'Quadlet Edge Proxy OK'; then
  c3_pass=true
  c3_msg="Live http://127.0.0.1:8090/ served Quadlet Edge Proxy OK."
  score=$((score + 25))
else
  c3_msg="HTTP probe failed: body=${_body1:-no-response}."
fi

# Check 4 (25 pts): Automatic crash recovery when podman kill stops edge-proxy
c4_pass=false
c4_msg="edge-proxy.service did not automatically recover after podman kill."
if [ "$_svc_state" = "active" ] && [ "$_c_status" = "running" ]; then
  _old_id=$(podman inspect --format '{{.Id}}' edge-proxy 2>/dev/null || true)
  _old_pid=$(podman inspect --format '{{.State.Pid}}' edge-proxy 2>/dev/null || true)
  podman kill edge-proxy >/dev/null 2>&1 || true

  _recovered=false
  _new_id=""
  _new_pid=""
  _i=0
  while [ "$_i" -lt 30 ]; do
    sleep 0.5
    _i=$((_i + 1))
    _cur_svc=$(systemctl is-active edge-proxy.service 2>/dev/null || true)
    _cur_st=$(podman inspect --format '{{.State.Status}}' edge-proxy 2>/dev/null || true)
    _new_id=$(podman inspect --format '{{.Id}}' edge-proxy 2>/dev/null || true)
    _new_pid=$(podman inspect --format '{{.State.Pid}}' edge-proxy 2>/dev/null || true)
    if [ "$_cur_svc" = "active" ] && [ "$_cur_st" = "running" ] && [ -n "$_new_pid" ] && { [ "$_new_id" != "$_old_id" ] || [ "$_new_pid" != "$_old_pid" ]; }; then
      _body2=$(curl -fsS --max-time 2 http://127.0.0.1:8090/ 2>/dev/null | tr -d '\r\n' || true)
      if printf '%s' "$_body2" | grep -q 'Quadlet Edge Proxy OK'; then
        _recovered=true
        break
      fi
    fi
  done

  if [ "$_recovered" = "true" ]; then
    c4_pass=true
    c4_msg="Verified automatic systemd restart after podman kill (PID ${_old_pid:-?} -> ${_new_pid:-?}) and HTTP recovery."
    score=$((score + 25))
  else
    c4_msg="Crash recovery timed out after podman kill (svc=$(systemctl is-active edge-proxy.service 2>/dev/null || true), pid=${_new_pid:-none})."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Quadlet unit authored & systemd-generated","passed":%s,"weight":25,"message":"%s"},{"name":"edge-proxy.service active with ro mount","passed":%s,"weight":25,"message":"%s"},{"name":"http://127.0.0.1:8090/ serves edge site","passed":%s,"weight":25,"message":"%s"},{"name":"Auto-recovery verified after podman kill","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
