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

# Check 1 (25 pts): /dev/vdc formatted ext4 and mounted at /srv/storage (noatime,nodev,rw)
c1_pass=false
c1_msg="/dev/vdc is not formatted ext4 and mounted at /srv/storage with noatime,nodev."
_fstype=$(blkid -p -s TYPE -o value /dev/vdc 2>/dev/null || blkid -s TYPE -o value /dev/vdc 2>/dev/null || true)
_uuid=$(blkid -p -s UUID -o value /dev/vdc 2>/dev/null || blkid -s UUID -o value /dev/vdc 2>/dev/null || true)
_st_src=$(findmnt -n -o SOURCE --target /srv/storage 2>/dev/null || true)
_st_fs=$(findmnt -n -o FSTYPE --target /srv/storage 2>/dev/null || true)
_st_opts=$(findmnt -n -o OPTIONS --target /srv/storage 2>/dev/null || true)

if [ "$_fstype" = "ext4" ] && [ "$_st_src" = "/dev/vdc" ] && [ "$_st_fs" = "ext4" ] && \
   has_opt "$_st_opts" "noatime" && has_opt "$_st_opts" "nodev" && has_opt "$_st_opts" "rw"; then
  c1_pass=true
  c1_msg="/dev/vdc formatted ext4 and mounted read-write at /srv/storage (noatime,nodev)."
  score=$((score + 25))
else
  c1_msg="/srv/storage mount mismatch: blkid=${_fstype:-none}, src=${_st_src:-none}, fs=${_st_fs:-none}, opts=${_st_opts:-none}."
fi

# Check 2 (25 pts): Read-only bind mount of /srv/storage/exports active at /var/www/public
c2_pass=false
c2_msg="/var/www/public is not an active read-only bind mount of /srv/storage/exports."
_pub_src=$(findmnt -n -o SOURCE --target /var/www/public 2>/dev/null || true)
_pub_fs=$(findmnt -n -o FSTYPE --target /var/www/public 2>/dev/null || true)
_pub_opts=$(findmnt -n -o OPTIONS --target /var/www/public 2>/dev/null || true)

if [ -d /srv/storage/exports ] && [ "$_pub_src" = "/dev/vdc[/exports]" ] && [ "$_pub_fs" = "ext4" ] && has_opt "$_pub_opts" "ro"; then
  c2_pass=true
  c2_msg="/var/www/public verified as read-only bind mount (${_pub_src}, ro)."
  score=$((score + 25))
else
  c2_msg="/var/www/public bind mount mismatch: src=${_pub_src:-none} (expected /dev/vdc[/exports]), fs=${_pub_fs:-none}, opts=${_pub_opts:-none}."
fi

# Check 3 (25 pts): Both mounts persisted cleanly in /etc/fstab and findmnt --verify passes
c3_pass=false
c3_msg="/etc/fstab is missing valid persistent entries for /srv/storage and/or /var/www/public."
_st_line=$(awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/srv/storage" { print $1 " " $3 " " $4; exit }' /etc/fstab 2>/dev/null || true)
_st_f_src=$(printf '%s' "$_st_line" | awk '{print $1}')
_st_f_type=$(printf '%s' "$_st_line" | awk '{print $2}')
_st_f_opts=$(printf '%s' "$_st_line" | awk '{print $3}')

_pub_line=$(awk '!/^[[:space:]]*#/ && NF >= 4 && $2 == "/var/www/public" { print $1 " " $3 " " $4; exit }' /etc/fstab 2>/dev/null || true)
_pub_f_src=$(printf '%s' "$_pub_line" | awk '{print $1}')
_pub_f_opts=$(printf '%s' "$_pub_line" | awk '{print $3}')

_st_fstab_ok=false
if [ -n "$_uuid" ] && [ "$_st_f_src" = "UUID=${_uuid}" ] && [ "$_st_f_type" = "ext4" ] && \
   has_opt "$_st_f_opts" "noatime" && has_opt "$_st_f_opts" "nodev"; then
  _st_fstab_ok=true
fi

_pub_fstab_ok=false
if [ "$_pub_f_src" = "/srv/storage/exports" ] && has_opt "$_pub_f_opts" "bind" && has_opt "$_pub_f_opts" "ro"; then
  _pub_fstab_ok=true
fi

_verify_rc=1
_mount_a_rc=1
if [ "$_st_fstab_ok" = "true" ] && [ "$_pub_fstab_ok" = "true" ]; then
  findmnt --verify --tab-file /etc/fstab >/dev/null 2>&1
  _verify_rc=$?
  mount -a >/dev/null 2>&1
  _mount_a_rc=$?
  if [ "$_verify_rc" -eq 0 ] && [ "$_mount_a_rc" -eq 0 ]; then
    c3_pass=true
    c3_msg="Both /srv/storage and /var/www/public persisted in /etc/fstab; findmnt --verify and mount -a passed."
    score=$((score + 25))
  else
    c3_msg="/etc/fstab validation failed: findmnt --verify exit=${_verify_rc}, mount -a exit=${_mount_a_rc}."
  fi
else
  c3_msg="/etc/fstab mismatch: storage_ok=${_st_fstab_ok} (src=${_st_f_src:-missing}, opts=${_st_f_opts:-missing}), bind_ok=${_pub_fstab_ok} (src=${_pub_f_src:-missing}, opts=${_pub_f_opts:-missing})."
fi

# Check 4 (25 pts): Live EROFS enforcement on /var/www/public & propagation from /srv/storage/exports
c4_pass=false
c4_msg="Read-only enforcement or bind-mount propagation test failed."
_ro_blocked=false
_prop_ok=false
if [ "$c1_pass" = "true" ] && [ "$c2_pass" = "true" ]; then
  _ro_probe="/var/www/public/.easyshell-ro-probe-$$"
  if ! printf 'deny\n' > "$_ro_probe" 2>/dev/null; then
    _ro_blocked=true
  else
    rm -f "$_ro_probe" 2>/dev/null || true
  fi

  _token="EASYSHELL-BIND-PROP-$$"
  _rw_probe="/srv/storage/exports/.easyshell-prop-$$"
  _pub_probe="/var/www/public/.easyshell-prop-$$"
  if printf '%s\n' "$_token" > "$_rw_probe" 2>/dev/null; then
    _seen=$(cat "$_pub_probe" 2>/dev/null | tr -d '\r\n' || true)
    if [ "$_seen" = "$_token" ]; then
      _prop_ok=true
    fi
    rm -f "$_rw_probe" 2>/dev/null || true
  fi
fi

if [ "$_ro_blocked" = "true" ] && [ "$_prop_ok" = "true" ]; then
  c4_pass=true
  c4_msg="Confirmed writes to /var/www/public fail (EROFS) while writes to /srv/storage/exports appear immediately in /var/www/public."
  score=$((score + 25))
else
  c4_msg="Isolation/propagation check failed: ro_blocked=${_ro_blocked}, propagation_ok=${_prop_ok}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/srv/storage mounted ext4 (noatime,nodev)","passed":%s,"weight":25,"message":"%s"},{"name":"Read-only bind mount at /var/www/public","passed":%s,"weight":25,"message":"%s"},{"name":"Persistent /etc/fstab & findmnt --verify","passed":%s,"weight":25,"message":"%s"},{"name":"EROFS isolation & live propagation","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
