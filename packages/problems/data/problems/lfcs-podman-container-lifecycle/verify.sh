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

_inspect=$(podman inspect web-edge 2>/dev/null || true)

# Check 1 (25 pts): Container web-edge exists, is running, and uses nginx:1.27-alpine
c1_pass=false
c1_msg="Podman container web-edge is not running from nginx:1.27-alpine."
_status=""
_img=""
if [ -n "$_inspect" ]; then
  _status=$(printf '%s' "$_inspect" | jq -r '.[0].State.Status // empty' 2>/dev/null || true)
  _img=$(printf '%s' "$_inspect" | jq -r '.[0].ImageName // .[0].Config.Image // empty' 2>/dev/null || true)
fi
_img_ok=false
case "$_img" in
  *nginx:1.27-alpine*) _img_ok=true ;;
esac
if [ "$_status" = "running" ] && [ "$_img_ok" = "true" ]; then
  c1_pass=true
  c1_msg="Container web-edge is running from ${_img}."
  score=$((score + 25))
else
  c1_msg="Container state/image mismatch: status=${_status:-missing}, image=${_img:-none}."
fi

# Check 2 (25 pts): Environment variable ENV_TIER=prod configured on web-edge
c2_pass=false
c2_msg="Environment variable ENV_TIER=prod is not set on container web-edge."
_has_env="false"
if [ -n "$_inspect" ]; then
  _has_env=$(printf '%s' "$_inspect" | jq -r 'any(.[0].Config.Env[]?; . == "ENV_TIER=prod")' 2>/dev/null || echo "false")
fi
if [ "$_has_env" = "true" ]; then
  c2_pass=true
  c2_msg="Confirmed ENV_TIER=prod in web-edge container environment."
  score=$((score + 25))
else
  c2_msg="ENV_TIER=prod not found in web-edge .Config.Env."
fi

# Check 3 (25 pts): Read-only bind mount /srv/web-content -> /usr/share/nginx/html
c3_pass=false
c3_msg="Read-only bind mount /srv/web-content -> /usr/share/nginx/html is missing or writable."
_mount_ok="false"
_mount_rw=""
if [ -n "$_inspect" ]; then
  _mount_ok=$(printf '%s' "$_inspect" | jq -r 'any(.[0].Mounts[]?; .Source == "/srv/web-content" and .Destination == "/usr/share/nginx/html" and .RW == false)' 2>/dev/null || echo "false")
  _mount_rw=$(printf '%s' "$_inspect" | jq -r '[.[0].Mounts[]? | select(.Destination == "/usr/share/nginx/html") | "\(.Source):RW=\(.RW)"] | join(",")' 2>/dev/null || true)
fi
if [ "$_mount_ok" = "true" ]; then
  c3_pass=true
  c3_msg="Verified read-only bind mount /srv/web-content:/usr/share/nginx/html (RW=false)."
  score=$((score + 25))
else
  c3_msg="Mount check failed: observed=[${_mount_rw:-none}] (expected /srv/web-content:RW=false)."
fi

# Check 4 (25 pts): Port 127.0.0.1:8088 -> 80/tcp mapped and serving /srv/web-content/index.html
c4_pass=false
c4_msg="http://127.0.0.1:8088/ is not serving /srv/web-content/index.html or port binding is wrong."
_port_ok="false"
if [ -n "$_inspect" ]; then
  _port_ok=$(printf '%s' "$_inspect" | jq -r 'any(.[0].NetworkSettings.Ports["80/tcp"][]?; .HostIp == "127.0.0.1" and .HostPort == "8088")' 2>/dev/null || echo "false")
fi
_body=$(curl -fsS --max-time 3 http://127.0.0.1:8088/ 2>/dev/null | tr -d '\r\n' || true)
if [ "$_port_ok" = "true" ] && printf '%s' "$_body" | grep -q 'EasyShell Edge Prod'; then
  c4_pass=true
  c4_msg="Port 127.0.0.1:8088 -> 80/tcp active and serving EasyShell Edge Prod."
  score=$((score + 25))
else
  c4_msg="Port/HTTP check failed: port_127_8088=${_port_ok}, body=${_body:-no-response}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Container web-edge running nginx:1.27-alpine","passed":%s,"weight":25,"message":"%s"},{"name":"Environment variable ENV_TIER=prod set","passed":%s,"weight":25,"message":"%s"},{"name":"Read-only bind mount /srv/web-content","passed":%s,"weight":25,"message":"%s"},{"name":"127.0.0.1:8088 serves /srv/web-content","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
