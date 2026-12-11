#!/bin/sh
set -u

score=0
max_score=100

FSTAB="/etc/fstab"

norm_opts() {
  printf '%s\n' "$1" | tr ',' '\n' | sort | tr '\n' ',' | sed 's/,$//'
}

# Verify a single fstab entry by mountpoint (exact 6 fields, unique target)
verify_entry() {
  exp_src="$1"
  exp_tgt="$2"
  exp_fstype="$3"
  exp_opts=$(norm_opts "$4")
  exp_dump="$5"
  exp_pass="$6"

  match_count=$(awk -v t="$exp_tgt" '
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    $2 == t { c++ }
    END { print c + 0 }
  ' "$FSTAB" 2>/dev/null)

  if [ "$match_count" != "1" ]; then
    return 1
  fi

  line=$(awk -v t="$exp_tgt" '
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    $2 == t { print $1, $2, $3, $4, $5, $6, NF; exit }
  ' "$FSTAB" 2>/dev/null)

  set -- $line
  if [ "${7:-0}" != "6" ]; then
    return 1
  fi
  got_opts=$(norm_opts "$4")
  if [ "$1" = "$exp_src" ] && [ "$2" = "$exp_tgt" ] && [ "$3" = "$exp_fstype" ] && [ "$got_opts" = "$exp_opts" ] && [ "$5" = "$exp_dump" ] && [ "$6" = "$exp_pass" ]; then
    return 0
  fi
  return 1
}

# Check 1 (20 pts): Strict 6-field syntax and findmnt --verify clean (0 parse errors, 0 warnings, no non-UUID errors)
c1_pass=false
c1_msg="/etc/fstab does not exist."
if [ -f "$FSTAB" ]; then
  bad_lines=$(awk '
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    NF != 6 { bad++; next }
    $5 !~ /^[01]$/ || $6 !~ /^[012]$/ { bad++; next }
    END { print bad + 0 }
  ' "$FSTAB" 2>/dev/null)

  if [ "$bad_lines" != "0" ]; then
    c1_msg="/etc/fstab has ${bad_lines} active line(s) without valid 6-field syntax (dump 0|1, pass 0|1|2)."
  else
    fm_out=$(findmnt --verify --tab-file "$FSTAB" 2>&1 || true)
    parse_errs=$(printf '%s\n' "$fm_out" | awk '/parse error/ { print $1; exit }')
    warns=$(printf '%s\n' "$fm_out" | awk '/warning/ { for (i=1; i<=NF; i++) if ($i ~ /^warning/) { print $(i-1); exit } }')
    other_errs=$(printf '%s\n' "$fm_out" | grep -E '\[E\]' | grep -v 'unreachable on boot required source: UUID=' | wc -l | tr -d ' ')
    if [ "${parse_errs:-0}" = "0" ] && [ "${warns:-0}" = "0" ] && [ "${other_errs:-0}" = "0" ]; then
      c1_pass=true
      c1_msg="/etc/fstab passes 6-field syntax and findmnt --verify (0 parse errors, 0 warnings)."
      score=$((score + 20))
    else
      c1_msg="findmnt --verify reported parse errors (${parse_errs:-?}), warnings (${warns:-?}), or unexpected errors (${other_errs:-?})."
    fi
  fi
fi

# Check 2 (20 pts): Broken /srv/archive entry is fixed
c2_pass=false
c2_msg="Legacy /srv/archive entry in /etc/fstab is missing or still broken."
if [ -f "$FSTAB" ]; then
  if grep -Fq 'noatme' "$FSTAB" 2>/dev/null; then
    c2_msg="Option typo noatme is still present in /etc/fstab."
  elif verify_entry "UUID=99999999-8888-7777-6666-555555555555" "/srv/archive" "ext4" "defaults,noatime" "0" "2"; then
    c2_pass=true
    c2_msg="/srv/archive entry is repaired with defaults,noatime 0 2."
    score=$((score + 20))
  else
    c2_msg="/srv/archive entry must be: UUID=99999999-8888-7777-6666-555555555555 /srv/archive ext4 defaults,noatime 0 2."
  fi
fi

# Check 3 (20 pts): /srv/data ext4 entry is present and exact
c3_pass=false
c3_msg="/srv/data entry is missing or incorrect in /etc/fstab."
if [ -f "$FSTAB" ] && verify_entry "UUID=11111111-2222-3333-4444-555555555555" "/srv/data" "ext4" "defaults,noatime" "0" "2"; then
  c3_pass=true
  c3_msg="/srv/data ext4 entry matches required UUID, options, dump, and pass fields."
  score=$((score + 20))
fi

# Check 4 (20 pts): /var/uploads (xfs) and /run/app-cache (tmpfs) entries are present and exact
c4_pass=false
c4_msg="/var/uploads or /run/app-cache entry is missing or incorrect in /etc/fstab."
if [ -f "$FSTAB" ]; then
  uploads_ok=false
  cache_ok=false
  if verify_entry "UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" "/var/uploads" "xfs" "defaults,nodev,nosuid,noexec" "0" "2"; then
    uploads_ok=true
  fi
  if verify_entry "tmpfs" "/run/app-cache" "tmpfs" "size=128m,mode=0755,noexec,nosuid" "0" "0"; then
    cache_ok=true
  fi
  if [ "$uploads_ok" = "true" ] && [ "$cache_ok" = "true" ]; then
    c4_pass=true
    c4_msg="Both /var/uploads (xfs) and /run/app-cache (tmpfs) entries are properly configured."
    score=$((score + 20))
  elif [ "$uploads_ok" != "true" ]; then
    c4_msg="/var/uploads entry must be: UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee /var/uploads xfs defaults,nodev,nosuid,noexec 0 2."
  else
    c4_msg="/run/app-cache entry must be: tmpfs /run/app-cache tmpfs size=128m,mode=0755,noexec,nosuid 0 0."
  fi
fi

# Check 5 (20 pts): All mountpoint directories exist and /etc/fstab.orig backup is preserved
c5_pass=false
c5_msg="One or more mountpoint directories are missing."
dirs_ok=true
missing_item=""
for d in /srv/archive /srv/data /var/uploads /run/app-cache; do
  if [ ! -d "$d" ]; then
    dirs_ok=false
    missing_item="$d"
    break
  fi
done
if [ "$dirs_ok" = "true" ]; then
  if [ ! -f /etc/fstab.orig ]; then
    c5_msg="Backup file /etc/fstab.orig was removed."
  else
    c5_pass=true
    c5_msg="All four mountpoint directories exist and /etc/fstab.orig is preserved."
    score=$((score + 20))
  fi
else
  c5_msg="Mountpoint directory ${missing_item} does not exist."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/fstab syntax and findmnt --verify checks","passed":%s,"weight":20,"message":"%s"},{"name":"Broken /srv/archive entry repaired","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/data (ext4) entry configured","passed":%s,"weight":20,"message":"%s"},{"name":"/var/uploads (xfs) and /run/app-cache (tmpfs) entries configured","passed":%s,"weight":20,"message":"%s"},{"name":"Mountpoint directories exist and backup preserved","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg" \
  "$c5_pass" "$c5_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
