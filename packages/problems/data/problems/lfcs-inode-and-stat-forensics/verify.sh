#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (30 pts): /srv/forensics/disguised.txt identifies /srv/forensics/docs/notes.txt
c1_pass=false
c1_msg="File /srv/forensics/disguised.txt does not exist."
if [ -f /srv/forensics/disguised.txt ]; then
  val=$(sed '/^[[:space:]]*$/d' /srv/forensics/disguised.txt 2>/dev/null | tr -d '\r' || true)
  if [ "$val" = "/srv/forensics/docs/notes.txt" ]; then
    c1_pass=true
    c1_msg="/srv/forensics/disguised.txt accurately identifies /srv/forensics/docs/notes.txt."
    score=$((score + 30))
  else
    c1_msg="/srv/forensics/disguised.txt must contain only the full path /srv/forensics/docs/notes.txt."
  fi
fi

# Check 2 (35 pts): /srv/forensics/aliases.txt lists all sorted paths sharing anchor.dat's inode
exp_aliases=$(printf '/srv/forensics/anchor.dat\n/srv/forensics/archive/mirror-b.dat\n/srv/forensics/cache/mirror-a.dat')
c2_pass=false
c2_msg="File /srv/forensics/aliases.txt does not exist."
if [ -f /srv/forensics/aliases.txt ]; then
  actual_aliases=$(sed '/^[[:space:]]*$/d' /srv/forensics/aliases.txt 2>/dev/null | tr -d '\r' || true)
  if [ "$actual_aliases" = "$exp_aliases" ]; then
    c2_pass=true
    c2_msg="/srv/forensics/aliases.txt lists all 3 hardlink paths sharing anchor.dat's inode in sorted order."
    score=$((score + 35))
  elif printf '%s\n' "$actual_aliases" | grep -Fq 'copy-not-hardlink.dat'; then
    c2_msg="/srv/forensics/aliases.txt includes copy-not-hardlink.dat, which has a different inode than anchor.dat."
  else
    c2_msg="/srv/forensics/aliases.txt does not match the sorted list of paths sharing anchor.dat's inode."
  fi
fi

# Check 3 (35 pts): /srv/forensics/newest.txt contains latest-capture.dat
c3_pass=false
c3_msg="File /srv/forensics/newest.txt does not exist."
if [ -f /srv/forensics/newest.txt ]; then
  newest_val=$(sed '/^[[:space:]]*$/d' /srv/forensics/newest.txt 2>/dev/null | tr -d '\r' || true)
  if [ "$newest_val" = "latest-capture.dat" ]; then
    c3_pass=true
    c3_msg="/srv/forensics/newest.txt accurately identifies latest-capture.dat."
    score=$((score + 35))
  elif [ "$newest_val" = "/srv/forensics/incoming/latest-capture.dat" ]; then
    c3_msg="/srv/forensics/newest.txt contains the full path; write only the filename (basename)."
  else
    c3_msg="/srv/forensics/newest.txt does not contain the newest original regular file's filename."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Disguised script path in /srv/forensics/disguised.txt","passed":%s,"weight":30,"message":"%s"},{"name":"Sorted hardlink aliases in /srv/forensics/aliases.txt","passed":%s,"weight":35,"message":"%s"},{"name":"Newest original filename in /srv/forensics/newest.txt","passed":%s,"weight":35,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
