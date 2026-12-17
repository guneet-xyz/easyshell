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

# Check 1 (25 pts): PVs /dev/vdc and /dev/vdd belong to VG vg_data
c1_pass=false
c1_msg="Physical volumes /dev/vdc and /dev/vdd are not both members of VG vg_data."
_pv_vdc=$(pvs --noheadings -o vg_name /dev/vdc 2>/dev/null | tr -d '[:space:]' || true)
_pv_vdd=$(pvs --noheadings -o vg_name /dev/vdd 2>/dev/null | tr -d '[:space:]' || true)
if [ "$_pv_vdc" = "vg_data" ] && [ "$_pv_vdd" = "vg_data" ]; then
  c1_pass=true
  c1_msg="Confirmed both /dev/vdc and /dev/vdd are PVs in VG vg_data."
  score=$((score + 25))
else
  c1_msg="PV VG membership mismatch: /dev/vdc=${_pv_vdc:-none}, /dev/vdd=${_pv_vdd:-none} (expected vg_data)."
fi

# Check 2 (25 pts): LV lv_app exists in vg_data with size >= 300M
c2_pass=false
c2_msg="Logical volume vg_data/lv_app (>= 300M) does not exist."
_lv_size=$(lvs --noheadings --units b --nosuffix -o lv_size vg_data/lv_app 2>/dev/null | tr -d '[:space:]' || echo "0")
if [ -b /dev/vg_data/lv_app ] && [ "$_lv_size" -ge 300000000 ] 2>/dev/null; then
  c2_pass=true
  c2_msg="Logical volume vg_data/lv_app verified (${_lv_size} bytes)."
  score=$((score + 25))
else
  c2_msg="Expected vg_data/lv_app >= 300M; got size=${_lv_size:-0} bytes."
fi

# Check 3 (25 pts): ext4 formatted and mounted read-write at /srv/app-data
c3_pass=false
c3_msg="vg_data/lv_app is not formatted ext4 and mounted read-write at /srv/app-data."
_fstype=$(blkid -p -s TYPE -o value /dev/vg_data/lv_app 2>/dev/null || blkid -s TYPE -o value /dev/vg_data/lv_app 2>/dev/null || true)
_uuid=$(blkid -p -s UUID -o value /dev/vg_data/lv_app 2>/dev/null || blkid -s UUID -o value /dev/vg_data/lv_app 2>/dev/null || true)
_mnt_src=$(findmnt -n -o SOURCE --target /srv/app-data 2>/dev/null || true)
_mnt_fs=$(findmnt -n -o FSTYPE --target /srv/app-data 2>/dev/null || true)

_src_match=false
case "$_mnt_src" in
  /dev/mapper/vg_data-lv_app|/dev/vg_data/lv_app|/dev/dm-*) _src_match=true ;;
esac

_rw_ok=false
if [ "$_src_match" = "true" ] && [ "$_mnt_fs" = "ext4" ]; then
  _probe="/srv/app-data/.easyshell-verify-$$"
  if printf 'ok\n' > "$_probe" 2>/dev/null && [ "$(cat "$_probe" 2>/dev/null || true)" = "ok" ]; then
    _rw_ok=true
  fi
  rm -f "$_probe" 2>/dev/null || true
fi

if [ "$_fstype" = "ext4" ] && [ "$_src_match" = "true" ] && [ "$_mnt_fs" = "ext4" ] && [ "$_rw_ok" = "true" ]; then
  c3_pass=true
  c3_msg="ext4 filesystem on vg_data/lv_app is mounted read-write at /srv/app-data (${_mnt_src})."
  score=$((score + 25))
else
  c3_msg="Mount check failed: blkid=${_fstype:-none}, mnt_src=${_mnt_src:-none}, mnt_fs=${_mnt_fs:-none}, writable=${_rw_ok}."
fi

# Check 4 (25 pts): Persistent /etc/fstab entry and clean mount -a
c4_pass=false
c4_msg="No valid persistent /etc/fstab entry found for /srv/app-data."
_fstab_line=$(awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/srv/app-data" { print $1 " " $3; exit }' /etc/fstab 2>/dev/null || true)
_fs_src=$(printf '%s' "$_fstab_line" | awk '{print $1}')
_fs_type=$(printf '%s' "$_fstab_line" | awk '{print $2}')

_fstab_src_ok=false
if [ "$_fs_src" = "/dev/vg_data/lv_app" ] || [ "$_fs_src" = "/dev/mapper/vg_data-lv_app" ]; then
  _fstab_src_ok=true
elif [ -n "$_uuid" ] && [ "$_fs_src" = "UUID=${_uuid}" ]; then
  _fstab_src_ok=true
fi

_mount_a_rc=1
if [ "$_fstab_src_ok" = "true" ] && [ "$_fs_type" = "ext4" ]; then
  mount -a >/dev/null 2>&1
  _mount_a_rc=$?
  if [ "$_mount_a_rc" -eq 0 ]; then
    c4_pass=true
    c4_msg="Persistent /etc/fstab entry verified (${_fs_src} -> /srv/app-data, ext4) and mount -a succeeded."
    score=$((score + 25))
  else
    c4_msg="/etc/fstab entry found (${_fs_src}), but mount -a failed (exit ${_mount_a_rc})."
  fi
else
  c4_msg="/etc/fstab mismatch for /srv/app-data: source=${_fs_src:-missing}, type=${_fs_type:-missing}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"PVs /dev/vdc & /dev/vdd in VG vg_data","passed":%s,"weight":25,"message":"%s"},{"name":"LV lv_app (>= 300 MiB) created","passed":%s,"weight":25,"message":"%s"},{"name":"ext4 formatted and mounted at /srv/app-data","passed":%s,"weight":25,"message":"%s"},{"name":"Persistent /etc/fstab entry & mount -a","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
