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

# Check 1 (25 pts): XFS filesystem with label logs on /dev/vdc1
c1_pass=false
c1_msg="/dev/vdc1 is not an XFS filesystem with label logs."
_fstype=$(blkid -p -s TYPE -o value /dev/vdc1 2>/dev/null || blkid -s TYPE -o value /dev/vdc1 2>/dev/null || true)
_label=$(blkid -p -s LABEL -o value /dev/vdc1 2>/dev/null || blkid -s LABEL -o value /dev/vdc1 2>/dev/null || true)
_uuid=$(blkid -p -s UUID -o value /dev/vdc1 2>/dev/null || blkid -s UUID -o value /dev/vdc1 2>/dev/null || true)

if [ -b /dev/vdc1 ] && [ "$_fstype" = "xfs" ] && [ "$_label" = "logs" ] && [ -n "$_uuid" ]; then
  c1_pass=true
  c1_msg="XFS filesystem verified on /dev/vdc1 (LABEL=logs, UUID=${_uuid})."
  score=$((score + 25))
else
  c1_msg="Expected /dev/vdc1 TYPE=xfs and LABEL=logs; got TYPE=${_fstype:-none}, LABEL=${_label:-none}."
fi

# Check 2 (25 pts): Live mount at /mnt/logs with noexec, nodev, nosuid
c2_pass=false
c2_msg="/mnt/logs is not mounted as XFS with noexec,nodev,nosuid."
_mnt_src=$(findmnt -n -o SOURCE --target /mnt/logs 2>/dev/null || true)
_mnt_fs=$(findmnt -n -o FSTYPE --target /mnt/logs 2>/dev/null || true)
_mnt_opts=$(findmnt -n -o OPTIONS --target /mnt/logs 2>/dev/null || true)

_miss_live=""
has_opt "$_mnt_opts" "noexec" || _miss_live="${_miss_live} noexec"
has_opt "$_mnt_opts" "nodev" || _miss_live="${_miss_live} nodev"
has_opt "$_mnt_opts" "nosuid" || _miss_live="${_miss_live} nosuid"

if [ "$_mnt_src" = "/dev/vdc1" ] && [ "$_mnt_fs" = "xfs" ] && [ -z "$_miss_live" ]; then
  c2_pass=true
  c2_msg="/dev/vdc1 mounted at /mnt/logs (xfs) with noexec,nodev,nosuid enforced."
  score=$((score + 25))
else
  c2_msg="Live mount mismatch: source=${_mnt_src:-none}, fstype=${_mnt_fs:-none}, missing_opts=${_miss_live:-none}."
fi

# Check 3 (25 pts): Persistent /etc/fstab entry with hardened options
c3_pass=false
c3_msg="No valid persistent /etc/fstab entry found for /mnt/logs with noexec,nodev,nosuid."
_fstab_line=$(awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/mnt/logs" { print $1 " " $3 " " $4; exit }' /etc/fstab 2>/dev/null || true)
_fs_src=$(printf '%s' "$_fstab_line" | awk '{print $1}')
_fs_type=$(printf '%s' "$_fstab_line" | awk '{print $2}')
_fs_opts=$(printf '%s' "$_fstab_line" | awk '{print $3}')

_src_ok=false
if [ -n "$_uuid" ] && [ "$_fs_src" = "UUID=${_uuid}" ]; then
  _src_ok=true
elif [ "$_fs_src" = "LABEL=logs" ]; then
  _src_ok=true
fi

_miss_fstab=""
has_opt "$_fs_opts" "noexec" || _miss_fstab="${_miss_fstab} noexec"
has_opt "$_fs_opts" "nodev" || _miss_fstab="${_miss_fstab} nodev"
has_opt "$_fs_opts" "nosuid" || _miss_fstab="${_miss_fstab} nosuid"

_mount_a_rc=1
if [ "$_src_ok" = "true" ] && [ "$_fs_type" = "xfs" ] && [ -z "$_miss_fstab" ]; then
  mount -a >/dev/null 2>&1
  _mount_a_rc=$?
  if [ "$_mount_a_rc" -eq 0 ]; then
    c3_pass=true
    c3_msg="Persistent /etc/fstab entry verified (${_fs_src} -> /mnt/logs, xfs, noexec,nodev,nosuid) and mount -a succeeded."
    score=$((score + 25))
  else
    c3_msg="Persistent /etc/fstab entry found, but mount -a failed (exit ${_mount_a_rc})."
  fi
else
  c3_msg="/etc/fstab mismatch for /mnt/logs: source=${_fs_src:-missing}, type=${_fs_type:-missing}, missing_opts=${_miss_fstab:-none}."
fi

# Check 4 (25 pts): Partition and XFS filesystem grown online (>= 420 MiB)
c4_pass=false
c4_msg="Partition or mounted XFS filesystem at /mnt/logs has not been expanded to >= 420 MiB."
_part_size=0
if [ -b /dev/vdc1 ]; then
  _part_size=$(blockdev --getsize64 /dev/vdc1 2>/dev/null || echo "0")
fi
_fs_bytes=0
if [ "$_mnt_src" = "/dev/vdc1" ] && [ "$_mnt_fs" = "xfs" ]; then
  _fs_bytes=$(df -B1 --output=size /mnt/logs 2>/dev/null | awk 'NR==2 {print $1}' || echo "0")
fi
_rw_ok=false
if [ "$_mnt_src" = "/dev/vdc1" ] && [ "$_mnt_fs" = "xfs" ]; then
  _probe="/mnt/logs/.easyshell-verify-$$"
  if printf 'ok\n' > "$_probe" 2>/dev/null && [ "$(cat "$_probe" 2>/dev/null || true)" = "ok" ]; then
    _rw_ok=true
  fi
  rm -f "$_probe" 2>/dev/null || true
fi

if [ "$_part_size" -ge 440401920 ] 2>/dev/null && [ "$_fs_bytes" -ge 440401920 ] 2>/dev/null && [ "$_rw_ok" = "true" ]; then
  c4_pass=true
  c4_msg="Partition (${_part_size} bytes) and live XFS filesystem (${_fs_bytes} bytes) expanded >= 420 MiB and writable."
  score=$((score + 25))
else
  c4_msg="Growth check failed: part_size=${_part_size} bytes, xfs_size=${_fs_bytes} bytes (need >= 440401920), writable=${_rw_ok} (did you run xfs_growfs?)."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"XFS filesystem with label logs","passed":%s,"weight":25,"message":"%s"},{"name":"Hardened live mount options (noexec,nodev,nosuid)","passed":%s,"weight":25,"message":"%s"},{"name":"Persistent /etc/fstab entry","passed":%s,"weight":25,"message":"%s"},{"name":"Online partition & XFS filesystem growth (>= 420 MiB)","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
