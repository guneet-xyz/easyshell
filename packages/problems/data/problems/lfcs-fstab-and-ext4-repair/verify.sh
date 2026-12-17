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

# Check 1 (25 pts): ext4 filesystem on /dev/vdc repaired to clean state
c1_pass=false
c1_msg="ext4 filesystem on /dev/vdc is not in a clean state (run e2fsck -fy /dev/vdc while unmounted)."
_fstype=$(blkid -p -s TYPE -o value /dev/vdc 2>/dev/null || blkid -s TYPE -o value /dev/vdc 2>/dev/null || true)
_uuid=$(blkid -p -s UUID -o value /dev/vdc 2>/dev/null || blkid -s UUID -o value /dev/vdc 2>/dev/null || true)
_fs_state=$(dumpe2fs -h /dev/vdc 2>/dev/null | awk -F: '/^Filesystem state:/ { gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2); print $2; exit }' || true)

if [ "$_fstype" = "ext4" ] && [ "$_fs_state" = "clean" ]; then
  c1_pass=true
  c1_msg="ext4 filesystem on /dev/vdc reports Filesystem state: clean."
  score=$((score + 25))
else
  c1_msg="Expected ext4 Filesystem state: clean on /dev/vdc; got type=${_fstype:-none}, state=${_fs_state:-unknown}."
fi

# Check 2 (25 pts): /etc/fstab entry for /mnt/archive repaired and validated
c2_pass=false
c2_msg="/etc/fstab entry for /mnt/archive is still broken or invalid."
_fstab_count=$(awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/mnt/archive" { c++ } END { print c+0 }' /etc/fstab 2>/dev/null || echo "0")
_fstab_line=$(awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/mnt/archive" { print $1 " " $3 " " $4; exit }' /etc/fstab 2>/dev/null || true)
_fs_src=$(printf '%s' "$_fstab_line" | awk '{print $1}')
_fs_type=$(printf '%s' "$_fstab_line" | awk '{print $2}')
_fs_opts=$(printf '%s' "$_fstab_line" | awk '{print $3}')

_src_ok=false
if [ -n "$_uuid" ] && [ "$_fs_src" = "UUID=${_uuid}" ]; then
  _src_ok=true
elif [ "$_fs_src" = "LABEL=archive" ]; then
  _src_ok=true
fi

_opts_ok=false
if has_opt "$_fs_opts" "noatime" && ! has_opt "$_fs_opts" "noatme" && ! has_opt "$_fs_opts" "invalidopt"; then
  _opts_ok=true
fi

_verify_rc=1
_mount_a_rc=1
if [ "$_fstab_count" -eq 1 ] 2>/dev/null && [ "$_src_ok" = "true" ] && [ "$_fs_type" = "ext4" ] && [ "$_opts_ok" = "true" ]; then
  findmnt --verify --tab-file /etc/fstab >/dev/null 2>&1
  _verify_rc=$?
  mount -a >/dev/null 2>&1
  _mount_a_rc=$?
  if [ "$_verify_rc" -eq 0 ] && [ "$_mount_a_rc" -eq 0 ]; then
    c2_pass=true
    c2_msg="/etc/fstab entry repaired (${_fs_src} -> /mnt/archive, ext4, ${_fs_opts}); findmnt --verify and mount -a passed."
    score=$((score + 25))
  else
    c2_msg="/etc/fstab validation failed: findmnt --verify exit=${_verify_rc}, mount -a exit=${_mount_a_rc}."
  fi
else
  c2_msg="/etc/fstab mismatch: entries=${_fstab_count}, src=${_fs_src:-missing}, type=${_fs_type:-missing}, opts=${_fs_opts:-missing}."
fi

# Check 3 (25 pts): /mnt/archive mounted read-write from /dev/vdc with noatime
c3_pass=false
c3_msg="/dev/vdc is not mounted read-write with noatime at /mnt/archive."
_mnt_src=$(findmnt -n -o SOURCE --target /mnt/archive 2>/dev/null || true)
_mnt_fs=$(findmnt -n -o FSTYPE --target /mnt/archive 2>/dev/null || true)
_mnt_opts=$(findmnt -n -o OPTIONS --target /mnt/archive 2>/dev/null || true)

if [ -d /mnt/archive ] && [ "$_mnt_src" = "/dev/vdc" ] && [ "$_mnt_fs" = "ext4" ] && has_opt "$_mnt_opts" "noatime" && has_opt "$_mnt_opts" "rw"; then
  c3_pass=true
  c3_msg="/dev/vdc mounted read-write at /mnt/archive (ext4, noatime)."
  score=$((score + 25))
else
  c3_msg="Live mount mismatch at /mnt/archive: source=${_mnt_src:-none}, fstype=${_mnt_fs:-none}, opts=${_mnt_opts:-none}."
fi

# Check 4 (25 pts): Existing archive payload /mnt/archive/manifest.json intact
c4_pass=false
c4_msg="Archive payload /mnt/archive/manifest.json or /mnt/archive/records/batch-01.txt is missing or altered."
_m_id=""
_m_sum=""
_m_rec=""
_m_st=""
_batch=""
if [ -f /mnt/archive/manifest.json ]; then
  _m_id=$(jq -r '.archive_id // empty' /mnt/archive/manifest.json 2>/dev/null || true)
  _m_sum=$(jq -r '.checksum // empty' /mnt/archive/manifest.json 2>/dev/null || true)
  _m_rec=$(jq -r '.records // empty' /mnt/archive/manifest.json 2>/dev/null || true)
  _m_st=$(jq -r '.status // empty' /mnt/archive/manifest.json 2>/dev/null || true)
fi
if [ -f /mnt/archive/records/batch-01.txt ]; then
  _batch=$(cat /mnt/archive/records/batch-01.txt 2>/dev/null | tr -d '\r\n' || true)
fi

if [ "$_m_id" = "arc-2026-q4" ] && [ "$_m_sum" = "7f3c9b12e4a0d8c1" ] && [ "$_m_rec" = "4096" ] && [ "$_m_st" = "verified" ] && [ "$_batch" = "BATCH-01-INTEGRITY-OK" ]; then
  c4_pass=true
  c4_msg="Archive payload verified intact (/mnt/archive/manifest.json and records/batch-01.txt)."
  score=$((score + 25))
else
  c4_msg="Payload check failed: archive_id=${_m_id:-missing}, checksum=${_m_sum:-missing}, records=${_m_rec:-missing}, batch=${_batch:-missing}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"ext4 filesystem repaired to clean state","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/fstab fixed and validated","passed":%s,"weight":25,"message":"%s"},{"name":"/mnt/archive mounted with noatime","passed":%s,"weight":25,"message":"%s"},{"name":"Archive payload manifest.json intact","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
