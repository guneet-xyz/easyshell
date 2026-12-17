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

_cfg="/etc/sysctl.d/99-production.conf"

# Check 1 (25 pts): /etc/sysctl.d/99-production.conf persists net.core.somaxconn=4096 & net.ipv4.tcp_syncookies=1
c1_pass=false
c1_msg="/etc/sysctl.d/99-production.conf is missing net.core.somaxconn=4096 or net.ipv4.tcp_syncookies=1."
_p_somax=false
_p_syn=false
if [ -f "$_cfg" ]; then
  grep -qE '^[[:space:]]*net\.core\.somaxconn[[:space:]]*=[[:space:]]*4096([[:space:]]*(#.*)?)?$' "$_cfg" 2>/dev/null && _p_somax=true
  grep -qE '^[[:space:]]*net\.ipv4\.tcp_syncookies[[:space:]]*=[[:space:]]*1([[:space:]]*(#.*)?)?$' "$_cfg" 2>/dev/null && _p_syn=true
fi
if [ "$_p_somax" = "true" ] && [ "$_p_syn" = "true" ]; then
  c1_pass=true
  c1_msg="Persisted net.core.somaxconn=4096 and net.ipv4.tcp_syncookies=1 in /etc/sysctl.d/99-production.conf."
  score=$((score + 25))
else
  c1_msg="Persisted network sysctl mismatch: file_exists=$([ -f "$_cfg" ] && echo true || echo false), somaxconn=${_p_somax}, tcp_syncookies=${_p_syn}."
fi

# Check 2 (25 pts): /etc/sysctl.d/99-production.conf persists vm.swappiness=10 & fs.file-max=2097152
c2_pass=false
c2_msg="/etc/sysctl.d/99-production.conf is missing vm.swappiness=10 or fs.file-max=2097152."
_p_swap=false
_p_fmax=false
if [ -f "$_cfg" ]; then
  grep -qE '^[[:space:]]*vm\.swappiness[[:space:]]*=[[:space:]]*10([[:space:]]*(#.*)?)?$' "$_cfg" 2>/dev/null && _p_swap=true
  grep -qE '^[[:space:]]*fs\.file-max[[:space:]]*=[[:space:]]*2097152([[:space:]]*(#.*)?)?$' "$_cfg" 2>/dev/null && _p_fmax=true
fi
if [ "$_p_swap" = "true" ] && [ "$_p_fmax" = "true" ]; then
  c2_pass=true
  c2_msg="Persisted vm.swappiness=10 and fs.file-max=2097152 in /etc/sysctl.d/99-production.conf."
  score=$((score + 25))
else
  c2_msg="Persisted VM/VFS sysctl mismatch: swappiness=${_p_swap}, file_max=${_p_fmax}."
fi

# Check 3 (25 pts): Live /proc/sys network parameters applied
c3_pass=false
c3_msg="Live /proc/sys values for somaxconn or tcp_syncookies do not match target."
_l_somax=$(cat /proc/sys/net/core/somaxconn 2>/dev/null | tr -d '[:space:]' || true)
_l_syn=$(cat /proc/sys/net/ipv4/tcp_syncookies 2>/dev/null | tr -d '[:space:]' || true)
if [ "$_l_somax" = "4096" ] && [ "$_l_syn" = "1" ]; then
  c3_pass=true
  c3_msg="Live kernel values confirmed: net.core.somaxconn=4096, net.ipv4.tcp_syncookies=1."
  score=$((score + 25))
else
  c3_msg="Live network sysctl mismatch: somaxconn=${_l_somax:-none}, tcp_syncookies=${_l_syn:-none}."
fi

# Check 4 (25 pts): Live /proc/sys memory & VFS parameters applied
c4_pass=false
c4_msg="Live /proc/sys values for vm.swappiness or fs.file-max do not match target."
_l_swap=$(cat /proc/sys/vm/swappiness 2>/dev/null | tr -d '[:space:]' || true)
_l_fmax=$(cat /proc/sys/fs/file-max 2>/dev/null | tr -d '[:space:]' || true)
if [ "$_l_swap" = "10" ] && [ "$_l_fmax" = "2097152" ]; then
  c4_pass=true
  c4_msg="Live kernel values confirmed: vm.swappiness=10, fs.file-max=2097152."
  score=$((score + 25))
else
  c4_msg="Live VM/VFS sysctl mismatch: swappiness=${_l_swap:-none}, file-max=${_l_fmax:-none}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Persisted somaxconn & tcp_syncookies in sysctl.d","passed":%s,"weight":25,"message":"%s"},{"name":"Persisted swappiness & file-max in sysctl.d","passed":%s,"weight":25,"message":"%s"},{"name":"Live /proc/sys network parameters match","passed":%s,"weight":25,"message":"%s"},{"name":"Live /proc/sys memory & file-max match","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
