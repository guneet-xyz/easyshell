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

_cf="/root/app/Containerfile"

# Check 1 (25 pts): /root/app/Containerfile authored with FROM alpine:3.21, COPY, EXPOSE 8089, USER 1000
c1_pass=false
c1_msg="/root/app/Containerfile is missing or incomplete."
_has_from=false
_has_copy=false
_has_exp=false
_has_user=false
if [ -f "$_cf" ]; then
  grep -qiE '^[[:space:]]*FROM[[:space:]]+(docker\.io/library/)?alpine:3\.21([[:space:]]|$)' "$_cf" 2>/dev/null && _has_from=true
  grep -qiE '^[[:space:]]*COPY[[:space:]]+.*server\.sh' "$_cf" 2>/dev/null && _has_copy=true
  grep -qiE '^[[:space:]]*EXPOSE[[:space:]]+8089(/tcp)?([[:space:]]|$)' "$_cf" 2>/dev/null && _has_exp=true
  grep -qiE '^[[:space:]]*USER[[:space:]]+1000(:[0-9]+)?([[:space:]]|$)' "$_cf" 2>/dev/null && _has_user=true
fi
if [ "$_has_from" = "true" ] && [ "$_has_copy" = "true" ] && [ "$_has_exp" = "true" ] && [ "$_has_user" = "true" ]; then
  c1_pass=true
  c1_msg="/root/app/Containerfile verified with FROM alpine:3.21, COPY server.sh, EXPOSE 8089, and USER 1000."
  score=$((score + 25))
else
  c1_msg="Containerfile mismatch: from=${_has_from}, copy=${_has_copy}, expose_8089=${_has_exp}, user_1000=${_has_user}."
fi

# Check 2 (25 pts): Image localhost/custom-api:1.0 built with non-root User=1000 and ExposedPorts 8089/tcp
c2_pass=false
c2_msg="Image localhost/custom-api:1.0 is missing or does not specify User=1000 and port 8089."
_img_json=$(podman image inspect localhost/custom-api:1.0 2>/dev/null || true)
_img_user=""
_img_exp="false"
if [ -n "$_img_json" ]; then
  _img_user=$(printf '%s' "$_img_json" | jq -r '.[0].Config.User // empty' 2>/dev/null || true)
  _img_exp=$(printf '%s' "$_img_json" | jq -r '(.[0].Config.ExposedPorts // {}) | has("8089/tcp") or has("8089")' 2>/dev/null || echo "false")
fi
_img_user_ok=false
case "$_img_user" in
  1000|1000:*) _img_user_ok=true ;;
esac
if [ -n "$_img_json" ] && [ "$_img_user_ok" = "true" ] && [ "$_img_exp" = "true" ]; then
  c2_pass=true
  c2_msg="Image localhost/custom-api:1.0 built with Config.User=${_img_user} and ExposedPorts 8089/tcp."
  score=$((score + 25))
else
  c2_msg="Image metadata mismatch: exists=$([ -n "$_img_json" ] && echo true || echo false), user=${_img_user:-root/empty}, expose_8089=${_img_exp}."
fi

# Check 3 (25 pts): Running container custom-api executes as non-root UID 1000
c3_pass=false
c3_msg="Container custom-api is not running from localhost/custom-api:1.0 as UID 1000."
_c_json=$(podman inspect custom-api 2>/dev/null || true)
_c_status=""
_c_img=""
_c_uid=""
if [ -n "$_c_json" ]; then
  _c_status=$(printf '%s' "$_c_json" | jq -r '.[0].State.Status // empty' 2>/dev/null || true)
  _c_img=$(printf '%s' "$_c_json" | jq -r '.[0].ImageName // .[0].Config.Image // empty' 2>/dev/null || true)
fi
if [ "$_c_status" = "running" ]; then
  _c_uid=$(podman exec custom-api id -u 2>/dev/null | tr -d '[:space:]' || true)
fi
_c_img_ok=false
case "$_c_img" in
  *custom-api:1.0*) _c_img_ok=true ;;
esac
if [ "$_c_status" = "running" ] && [ "$_c_img_ok" = "true" ] && [ "$_c_uid" = "1000" ]; then
  c3_pass=true
  c3_msg="Container custom-api is running from ${_c_img} as non-root UID 1000."
  score=$((score + 25))
else
  c3_msg="Container runtime check failed: status=${_c_status:-missing}, image=${_c_img:-none}, uid=${_c_uid:-unknown}."
fi

# Check 4 (25 pts): Live HTTP probe http://127.0.0.1:8089/health returns healthy JSON
c4_pass=false
c4_msg="http://127.0.0.1:8089/health failed or returned unexpected payload."
_port_ok="false"
if [ -n "$_c_json" ]; then
  _port_ok=$(printf '%s' "$_c_json" | jq -r 'any(.[0].NetworkSettings.Ports["8089/tcp"][]?; .HostIp == "127.0.0.1" and .HostPort == "8089")' 2>/dev/null || echo "false")
fi
_body=$(curl -fsS --max-time 3 http://127.0.0.1:8089/health 2>/dev/null | tr -d '\r\n' || true)
_st=$(printf '%s' "$_body" | jq -r '.status // empty' 2>/dev/null || true)
_app=$(printf '%s' "$_body" | jq -r '.app // empty' 2>/dev/null || true)
if [ "$_port_ok" = "true" ] && [ "$_st" = "ok" ] && [ "$_app" = "custom-api" ]; then
  c4_pass=true
  c4_msg="Live http://127.0.0.1:8089/health responded with {\"status\":\"ok\",\"app\":\"custom-api\"}."
  score=$((score + 25))
else
  c4_msg="HTTP health check failed: port_127_8089=${_port_ok}, body=${_body:-no-response}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/root/app/Containerfile authored cleanly","passed":%s,"weight":25,"message":"%s"},{"name":"Image localhost/custom-api:1.0 non-root config","passed":%s,"weight":25,"message":"%s"},{"name":"Container custom-api running as UID 1000","passed":%s,"weight":25,"message":"%s"},{"name":"Live http://127.0.0.1:8089/health responds OK","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
