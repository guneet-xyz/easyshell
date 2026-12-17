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

has_opt() {
  case ",$1," in
    *,"$2",*) return 0 ;;
    *) return 1 ;;
  esac
}

score=0
max_score=100

# Check 1 (25 pts): Active 128M swap partition /dev/vdc1 with priority 10
c1_pass=false
c1_msg="Swap partition /dev/vdc1 (>= 128 MiB, priority 10) is not active."
_p_line=$(awk '$1 == "/dev/vdc1" { print $2 " " $3 " " $5; exit }' /proc/swaps 2>/dev/null || true)
_p_type=$(printf '%s' "$_p_line" | awk '{print $1}')
_p_kb=$(printf '%s' "$_p_line" | awk '{print $2}')
_p_prio=$(printf '%s' "$_p_line" | awk '{print $3}')
_p_uuid=$(blkid -p -s UUID -o value /dev/vdc1 2>/dev/null || blkid -s UUID -o value /dev/vdc1 2>/dev/null || true)

if [ "$_p_type" = "partition" ] && [ "${_p_kb:-0}" -ge 120000 ] 2>/dev/null && [ "$_p_prio" = "10" ]; then
  c1_pass=true
  c1_msg="Active swap partition /dev/vdc1 verified (${_p_kb} KiB, priority 10)."
  score=$((score + 25))
else
  c1_msg="Swap partition mismatch in /proc/swaps: type=${_p_type:-none}, size_kb=${_p_kb:-0}, prio=${_p_prio:-none} (expected partition, >=120000 KiB, prio=10)."
fi

# Check 2 (25 pts): Active 64M swapfile /swapfile (mode 0600, non-sparse) with priority 5
c2_pass=false
c2_msg="Swapfile /swapfile (64 MiB, mode 0600, priority 5) is not active."
_f_line=$(awk '$1 == "/swapfile" { print $2 " " $3 " " $5; exit }' /proc/swaps 2>/dev/null || true)
_f_type=$(printf '%s' "$_f_line" | awk '{print $1}')
_f_kb=$(printf '%s' "$_f_line" | awk '{print $2}')
_f_prio=$(printf '%s' "$_f_line" | awk '{print $3}')
_f_mode=""
_f_nonsparse=false
if [ -f /swapfile ]; then
  _f_mode=$(stat -c '%a' /swapfile 2>/dev/null || true)
  _f_blocks=$(stat -c '%b' /swapfile 2>/dev/null || echo "0")
  _f_bytes=$(stat -c '%s' /swapfile 2>/dev/null || echo "0")
  if [ "$((_f_blocks * 512))" -ge "$_f_bytes" ] 2>/dev/null && [ "$_f_bytes" -ge 62914560 ] 2>/dev/null; then
    _f_nonsparse=true
  fi
fi

if [ "$_f_type" = "file" ] && [ "${_f_kb:-0}" -ge 60000 ] 2>/dev/null && [ "$_f_prio" = "5" ] && [ "$_f_mode" = "600" ] && [ "$_f_nonsparse" = "true" ]; then
  c2_pass=true
  c2_msg="Active non-sparse swapfile /swapfile verified (${_f_kb} KiB, mode 0600, priority 5)."
  score=$((score + 25))
else
  c2_msg="Swapfile mismatch: type=${_f_type:-none}, size_kb=${_f_kb:-0}, prio=${_f_prio:-none}, mode=${_f_mode:-none}, nonsparse=${_f_nonsparse}."
fi

# Check 3 (25 pts): Both swap entries persisted in /etc/fstab with priorities
c3_pass=false
c3_msg="/etc/fstab is missing persistent swap entries with pri=10 (/dev/vdc1) and pri=5 (/swapfile)."
_part_fstab_opts=$(awk -v uuid="${_p_uuid:-}" '
  !/^[[:space:]]*#/ && NF >= 4 && $3 == "swap" {
    if ($1 == "/dev/vdc1" || (uuid != "" && $1 == "UUID=" uuid)) {
      print $4 " " $5 " " $6
      exit
    }
  }
' /etc/fstab 2>/dev/null || true)
_file_fstab_opts=$(awk '
  !/^[[:space:]]*#/ && NF >= 4 && $3 == "swap" && $1 == "/swapfile" {
    print $4 " " $5 " " $6
    exit
  }
' /etc/fstab 2>/dev/null || true)

_p_f_o=$(printf '%s' "$_part_fstab_opts" | awk '{print $1}')
_p_f_dp=$(printf '%s' "$_part_fstab_opts" | awk '{print $2 ":" $3}')
_f_f_o=$(printf '%s' "$_file_fstab_opts" | awk '{print $1}')
_f_f_dp=$(printf '%s' "$_file_fstab_opts" | awk '{print $2 ":" $3}')

_p_fstab_ok=false
if [ -n "$_p_f_o" ] && has_opt "$_p_f_o" "pri=10" && [ "$_p_f_dp" = "0:0" ]; then
  _p_fstab_ok=true
fi
_f_fstab_ok=false
if [ -n "$_f_f_o" ] && has_opt "$_f_f_o" "pri=5" && [ "$_f_f_dp" = "0:0" ]; then
  _f_fstab_ok=true
fi

if [ "$_p_fstab_ok" = "true" ] && [ "$_f_fstab_ok" = "true" ]; then
  c3_pass=true
  c3_msg="Both swap entries persisted in /etc/fstab with pri=10 (/dev/vdc1) and pri=5 (/swapfile)."
  score=$((score + 25))
else
  c3_msg="/etc/fstab swap entries incomplete: part_ok=${_p_fstab_ok} (opts=${_p_f_o:-missing}), file_ok=${_f_fstab_ok} (opts=${_f_f_o:-missing})."
fi

# Check 4 (25 pts): vm.swappiness=20 persistent in /etc/sysctl.d/99-swap.conf and live
c4_pass=false
c4_msg="vm.swappiness=20 is not configured both persistently and live."
_live_swap=$(cat /proc/sys/vm/swappiness 2>/dev/null | tr -d '[:space:]' || true)
_conf_ok=false
if [ -r /etc/sysctl.d/99-swap.conf ]; then
  if awk '!/^[[:space:]]*[#;]/ { gsub(/[[:space:]]+/, ""); if ($0 == "vm.swappiness=20") found=1 } END { exit !found }' /etc/sysctl.d/99-swap.conf 2>/dev/null; then
    _conf_ok=true
  fi
fi

if [ "$_live_swap" = "20" ] && [ "$_conf_ok" = "true" ]; then
  c4_pass=true
  c4_msg="vm.swappiness=20 confirmed in /etc/sysctl.d/99-swap.conf and live /proc/sys/vm/swappiness."
  score=$((score + 25))
else
  c4_msg="Swappiness mismatch: live=${_live_swap:-unknown}, conf_ok=${_conf_ok} (expected 20 in /etc/sysctl.d/99-swap.conf and live)."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"128M swap partition /dev/vdc1 (pri=10)","passed":%s,"weight":25,"message":"%s"},{"name":"64M swapfile /swapfile (0600, pri=5)","passed":%s,"weight":25,"message":"%s"},{"name":"Persistent /etc/fstab swap entries","passed":%s,"weight":25,"message":"%s"},{"name":"vm.swappiness=20 persistent & live","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
