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

# Check 1 (25 pts): GPT partition table on /dev/vdc and /dev/vdc1 (~200 MiB)
c1_pass=false
c1_msg="/dev/vdc does not have a GPT partition /dev/vdc1 of at least 180 MiB."
_pttype=$(blkid -p -s PTTYPE -o value /dev/vdc 2>/dev/null || blkid -s PTTYPE -o value /dev/vdc 2>/dev/null || true)
_part_size=0
if [ -b /dev/vdc1 ]; then
  _part_size=$(blockdev --getsize64 /dev/vdc1 2>/dev/null || echo "0")
fi
if [ "$_pttype" = "gpt" ] && [ -b /dev/vdc1 ] && [ "$_part_size" -ge 188743680 ] 2>/dev/null; then
  c1_pass=true
  c1_msg="GPT partition /dev/vdc1 detected (${_part_size} bytes)."
  score=$((score + 25))
else
  c1_msg="Expected GPT /dev/vdc1 >= 180 MiB; got PTTYPE=${_pttype:-none}, size=${_part_size} bytes."
fi

# Check 2 (25 pts): ext4 filesystem with label appdata on /dev/vdc1
c2_pass=false
c2_msg="/dev/vdc1 is not formatted as ext4 with label appdata."
_fstype=$(blkid -p -s TYPE -o value /dev/vdc1 2>/dev/null || blkid -s TYPE -o value /dev/vdc1 2>/dev/null || true)
_label=$(blkid -p -s LABEL -o value /dev/vdc1 2>/dev/null || blkid -s LABEL -o value /dev/vdc1 2>/dev/null || true)
_uuid=$(blkid -p -s UUID -o value /dev/vdc1 2>/dev/null || blkid -s UUID -o value /dev/vdc1 2>/dev/null || true)

if [ "$_fstype" = "ext4" ] && [ "$_label" = "appdata" ] && [ -n "$_uuid" ]; then
  c2_pass=true
  c2_msg="ext4 filesystem verified on /dev/vdc1 (LABEL=appdata, UUID=${_uuid})."
  score=$((score + 25))
else
  c2_msg="Expected TYPE=ext4 and LABEL=appdata on /dev/vdc1; got TYPE=${_fstype:-none}, LABEL=${_label:-none}."
fi

# Check 3 (25 pts): Persistent /etc/fstab entry using UUID= or LABEL=
c3_pass=false
c3_msg="No valid persistent /etc/fstab entry found for /mnt/appdata using UUID= or LABEL=."
_fstab_line=$(awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/mnt/appdata" { print $1 " " $3 " " $4; exit }' /etc/fstab 2>/dev/null || true)
_fs_src=$(printf '%s' "$_fstab_line" | awk '{print $1}')
_fs_type=$(printf '%s' "$_fstab_line" | awk '{print $2}')

_src_ok=false
if [ -n "$_uuid" ] && [ "$_fs_src" = "UUID=${_uuid}" ]; then
  _src_ok=true
elif [ "$_fs_src" = "LABEL=appdata" ]; then
  _src_ok=true
fi

_verify_rc=1
if [ "$_src_ok" = "true" ] && [ "$_fs_type" = "ext4" ]; then
  findmnt --verify --tab-file /etc/fstab >/dev/null 2>&1
  _verify_rc=$?
  if [ "$_verify_rc" -eq 0 ]; then
    c3_pass=true
    c3_msg="Persistent /etc/fstab entry verified (${_fs_src} -> /mnt/appdata, ext4) and findmnt --verify passed."
    score=$((score + 25))
  else
    c3_msg="Persistent /etc/fstab entry found (${_fs_src}), but findmnt --verify failed (exit ${_verify_rc})."
  fi
else
  c3_msg="Expected /etc/fstab entry for /mnt/appdata with UUID=${_uuid:-<uuid>} or LABEL=appdata and fstype ext4; got source=${_fs_src:-missing}, type=${_fs_type:-missing}."
fi

# Check 4 (25 pts): Live mount, mount -a, and read-write test
c4_pass=false
c4_msg="/mnt/appdata is not mounted read-write from /dev/vdc1."
_mount_a_rc=1
mount -a >/dev/null 2>&1
_mount_a_rc=$?
_mnt_src=$(findmnt -n -o SOURCE --target /mnt/appdata 2>/dev/null || true)
_mnt_fs=$(findmnt -n -o FSTYPE --target /mnt/appdata 2>/dev/null || true)
_rw_ok=false
if [ "$_mnt_src" = "/dev/vdc1" ] && [ "$_mnt_fs" = "ext4" ]; then
  _probe="/mnt/appdata/.easyshell-verify-$$"
  if printf 'ok\n' > "$_probe" 2>/dev/null && [ "$(cat "$_probe" 2>/dev/null || true)" = "ok" ]; then
    _rw_ok=true
  fi
  rm -f "$_probe" 2>/dev/null || true
fi

if [ "$_mount_a_rc" -eq 0 ] && [ "$_mnt_src" = "/dev/vdc1" ] && [ "$_mnt_fs" = "ext4" ] && [ "$_rw_ok" = "true" ]; then
  c4_pass=true
  c4_msg="/dev/vdc1 is mounted read-write at /mnt/appdata (ext4), mount -a succeeded, and write probe passed."
  score=$((score + 25))
else
  c4_msg="Mount check failed: mount -a exit=${_mount_a_rc}, source=${_mnt_src:-none}, fstype=${_mnt_fs:-none}, writable=${_rw_ok}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"GPT partition /dev/vdc1 (~200 MiB)","passed":%s,"weight":25,"message":"%s"},{"name":"ext4 filesystem with label appdata","passed":%s,"weight":25,"message":"%s"},{"name":"Persistent /etc/fstab entry (UUID= or LABEL=)","passed":%s,"weight":25,"message":"%s"},{"name":"Live mount, mount -a, and write probe","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
