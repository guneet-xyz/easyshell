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

# Check 1 (25 pts): LVM metadata proof that 64M snapshot lv_pg_snap of lv_pg was created
c1_pass=false
c1_msg="No LVM metadata record found proving snapshot lv_pg_snap (>= 64M) was created from vg_db/lv_pg."
_snap_proof=false
for _vgf in /etc/lvm/archive/vg_db_*.vg /etc/lvm/backup/vg_db; do
  [ -r "$_vgf" ] || continue
  _ok=$(awk '
    /^[[:space:]]*lv_pg_snap[[:space:]]*\{/ { in_cow=1; cow_depth=1; next }
    in_cow {
      if ($0 ~ /\{/) cow_depth++
      if ($0 ~ /^[[:space:]]*extent_count[[:space:]]*=/) {
        val=$3
        if (val + 0 >= 16) cow_extents=val + 0
      }
      if ($0 ~ /\}/) {
        cow_depth--
        if (cow_depth <= 0) in_cow=0
      }
      next
    }
    /^[[:space:]]*snapshot[0-9]+[[:space:]]*\{/ {
      in_snap=1; snap_depth=1; has_type=0; has_origin=0; has_cow=0; next
    }
    in_snap {
      if ($0 ~ /\{/) snap_depth++
      if ($0 ~ /^[[:space:]]*type[[:space:]]*=[[:space:]]*"snapshot"/) has_type=1
      if ($0 ~ /^[[:space:]]*origin[[:space:]]*=[[:space:]]*"lv_pg"/) has_origin=1
      if ($0 ~ /^[[:space:]]*cow_store[[:space:]]*=[[:space:]]*"lv_pg_snap"/) has_cow=1
      if ($0 ~ /\}/) {
        snap_depth--
        if (snap_depth <= 0) {
          if (has_type && has_origin && has_cow) snap_ok=1
          in_snap=0
        }
      }
      next
    }
    END {
      if (snap_ok && cow_extents >= 16) print "ok"
    }
  ' "$_vgf" 2>/dev/null || true)
  if [ "$_ok" = "ok" ]; then
    _snap_proof=true
    break
  fi
done

if [ "$_snap_proof" = "true" ]; then
  c1_pass=true
  c1_msg="Verified LVM metadata archive proving snapshot lv_pg_snap (>= 64 MiB) of vg_db/lv_pg."
  score=$((score + 25))
fi

# Check 2 (25 pts): Backup archive /var/backups/pgdata-snap.tar.gz exists & is valid gzip tar
c2_pass=false
c2_msg="Backup archive /var/backups/pgdata-snap.tar.gz is missing or not a valid gzip tar archive."
_tar_ok=false
if [ -s /var/backups/pgdata-snap.tar.gz ]; then
  if tar -tzf /var/backups/pgdata-snap.tar.gz >/dev/null 2>&1; then
    _tar_ok=true
    c2_pass=true
    c2_msg="/var/backups/pgdata-snap.tar.gz exists and passed tar -tzf integrity check."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): Extracted archive contents match exact dataset SHA-256 checksums
c3_pass=false
c3_msg="Archive contents do not match all required /var/lib/pgdata dataset files."
if [ "$_tar_ok" = "true" ]; then
  _tmpd="/tmp/.easyshell-snap-verify-$$"
  rm -rf "$_tmpd" 2>/dev/null || true
  mkdir -p "$_tmpd"
  if tar -xzf /var/backups/pgdata-snap.tar.gz -C "$_tmpd" >/dev/null 2>&1; then
    _root="$_tmpd"
    if [ ! -f "$_root/PG_VERSION" ] && [ -f "$_root/pgdata-snap/PG_VERSION" ]; then
      _root="$_root/pgdata-snap"
    elif [ ! -f "$_root/PG_VERSION" ] && [ -f "$_root/pgdata/PG_VERSION" ]; then
      _root="$_root/pgdata"
    fi
    _bad=""
    for _rel in PG_VERSION postgresql.conf WAL_MARKER base/ledger.csv base/accounts.json; do
      if [ ! -f "$_root/$_rel" ] || [ ! -f "/var/lib/pgdata/$_rel" ]; then
        _bad="${_bad} missing:${_rel}"
      else
        _h_arch=$(sha256sum "$_root/$_rel" 2>/dev/null | awk '{print $1}')
        _h_live=$(sha256sum "/var/lib/pgdata/$_rel" 2>/dev/null | awk '{print $1}')
        if [ -z "$_h_arch" ] || [ "$_h_arch" != "$_h_live" ]; then
          _bad="${_bad} mismatch:${_rel}"
        fi
      fi
    done
    if [ -z "$_bad" ]; then
      c3_pass=true
      c3_msg="All 5 dataset files in /var/backups/pgdata-snap.tar.gz match exact SHA-256 checksums."
      score=$((score + 25))
    else
      c3_msg="Archive verification failed:${_bad}."
    fi
  else
    c3_msg="Failed to extract /var/backups/pgdata-snap.tar.gz."
  fi
  rm -rf "$_tmpd" 2>/dev/null || true
fi

# Check 4 (25 pts): Snapshot cleanly unmounted & removed; live /var/lib/pgdata healthy
c4_pass=false
c4_msg="Snapshot lv_pg_snap is still present/mounted or /var/lib/pgdata is unhealthy."
_snap_still=false
if lvs vg_db/lv_pg_snap >/dev/null 2>&1; then
  _snap_still=true
fi
_snap_mnt=$(findmnt -rn -o TARGET 2>/dev/null | grep -E 'pgdata-snap' || true)
_snap_dev_mnt=$(findmnt -rn -o SOURCE 2>/dev/null | grep -E 'lv_pg_snap' || true)
_live_src=$(findmnt -n -o SOURCE --target /var/lib/pgdata 2>/dev/null || true)
_live_fs=$(findmnt -n -o FSTYPE --target /var/lib/pgdata 2>/dev/null || true)
_live_src_ok=false
case "$_live_src" in
  /dev/mapper/vg_db-lv_pg|/dev/vg_db/lv_pg|/dev/dm-*) _live_src_ok=true ;;
esac

if [ "$_snap_still" = "false" ] && [ -z "$_snap_mnt" ] && [ -z "$_snap_dev_mnt" ] && [ "$_live_src_ok" = "true" ] && [ "$_live_fs" = "ext4" ] && [ -f /var/lib/pgdata/WAL_MARKER ]; then
  c4_pass=true
  c4_msg="Snapshot lv_pg_snap cleanly unmounted and removed; /var/lib/pgdata remains mounted and intact."
  score=$((score + 25))
else
  c4_msg="Cleanup/health check failed: snap_exists=${_snap_still}, snap_mnt=${_snap_mnt:-none}, live_src=${_live_src:-none}, live_fs=${_live_fs:-none}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"LVM snapshot lv_pg_snap (64M) created","passed":%s,"weight":25,"message":"%s"},{"name":"Backup archive pgdata-snap.tar.gz valid","passed":%s,"weight":25,"message":"%s"},{"name":"Archive dataset checksums match","passed":%s,"weight":25,"message":"%s"},{"name":"Snapshot cleanly removed & live DB healthy","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
