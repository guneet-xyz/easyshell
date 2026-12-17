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

# Check 1 (25 pts): VG vg_store includes both /dev/vdc and /dev/vdd
c1_pass=false
c1_msg="VG vg_store does not contain both /dev/vdc and /dev/vdd."
_pv_vdc=$(pvs --noheadings -o vg_name /dev/vdc 2>/dev/null | tr -d '[:space:]' || true)
_pv_vdd=$(pvs --noheadings -o vg_name /dev/vdd 2>/dev/null | tr -d '[:space:]' || true)
if [ "$_pv_vdc" = "vg_store" ] && [ "$_pv_vdd" = "vg_store" ]; then
  c1_pass=true
  c1_msg="VG vg_store confirmed with both /dev/vdc and /dev/vdd."
  score=$((score + 25))
else
  c1_msg="PV VG mismatch: /dev/vdc=${_pv_vdc:-none}, /dev/vdd=${_pv_vdd:-none} (expected vg_store)."
fi

# Check 2 (25 pts): LV vg_store/lv_media extended to >= 300 MiB
c2_pass=false
c2_msg="LV vg_store/lv_media has not been extended to >= 300 MiB."
_lv_size=$(lvs --noheadings --units b --nosuffix -o lv_size vg_store/lv_media 2>/dev/null | tr -d '[:space:]' || echo "0")
if [ -b /dev/vg_store/lv_media ] && [ "$_lv_size" -ge 300000000 ] 2>/dev/null; then
  c2_pass=true
  c2_msg="LV vg_store/lv_media extended to ${_lv_size} bytes."
  score=$((score + 25))
else
  c2_msg="Expected vg_store/lv_media >= 300M; got ${_lv_size:-0} bytes."
fi

# Check 3 (25 pts): Live ext4 filesystem resized online (>= 280 MiB)
c3_pass=false
c3_msg="ext4 filesystem at /srv/media has not been resized online."
_mnt_src=$(findmnt -n -o SOURCE --target /srv/media 2>/dev/null || true)
_mnt_fs=$(findmnt -n -o FSTYPE --target /srv/media 2>/dev/null || true)
_src_match=false
case "$_mnt_src" in
  /dev/mapper/vg_store-lv_media|/dev/vg_store/lv_media|/dev/dm-*) _src_match=true ;;
esac
_fs_bytes=0
if [ "$_src_match" = "true" ] && [ "$_mnt_fs" = "ext4" ]; then
  _fs_bytes=$(df -B1 --output=size /srv/media 2>/dev/null | awk 'NR==2 {print $1}' || echo "0")
fi

if [ "$_src_match" = "true" ] && [ "$_mnt_fs" = "ext4" ] && [ "$_fs_bytes" -ge 280000000 ] 2>/dev/null; then
  c3_pass=true
  c3_msg="Mounted ext4 filesystem at /srv/media resized to ${_fs_bytes} bytes."
  score=$((score + 25))
else
  c3_msg="Filesystem resize check failed: src=${_mnt_src:-none}, fstype=${_mnt_fs:-none}, size=${_fs_bytes} bytes (need >= 280000000; did you pass -r or run resize2fs?)."
fi

# Check 4 (25 pts): Sentinel file /srv/media/keep.txt intact, fstab preserved, writable
c4_pass=false
c4_msg="Sentinel file /srv/media/keep.txt is missing/corrupted or /srv/media is not writable."
_keep=""
if [ -f /srv/media/keep.txt ]; then
  _keep=$(cat /srv/media/keep.txt 2>/dev/null | tr -d '\r\n' || true)
fi
_fstab_ok=false
if awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/srv/media" && $3 == "ext4" { found=1 } END { exit !found }' /etc/fstab 2>/dev/null; then
  _fstab_ok=true
fi
_rw_ok=false
if [ "$_src_match" = "true" ] && [ "$_mnt_fs" = "ext4" ]; then
  _probe="/srv/media/.easyshell-verify-$$"
  if printf 'ok\n' > "$_probe" 2>/dev/null && [ "$(cat "$_probe" 2>/dev/null || true)" = "ok" ]; then
    _rw_ok=true
  fi
  rm -f "$_probe" 2>/dev/null || true
fi

if [ "$_keep" = "EASYSHELL-MEDIA-SENTINEL-2026-DO-NOT-DELETE" ] && [ "$_fstab_ok" = "true" ] && [ "$_rw_ok" = "true" ]; then
  c4_pass=true
  c4_msg="Sentinel /srv/media/keep.txt intact, /etc/fstab entry preserved, and volume writable."
  score=$((score + 25))
else
  c4_msg="Data/mount integrity failed: sentinel_ok=$([ "$_keep" = "EASYSHELL-MEDIA-SENTINEL-2026-DO-NOT-DELETE" ] && echo true || echo false), fstab_ok=${_fstab_ok}, writable=${_rw_ok}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"VG vg_store extended with /dev/vdd","passed":%s,"weight":25,"message":"%s"},{"name":"LV lv_media extended (>= 300 MiB)","passed":%s,"weight":25,"message":"%s"},{"name":"ext4 filesystem resized online","passed":%s,"weight":25,"message":"%s"},{"name":"Sentinel keep.txt preserved & writable","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
