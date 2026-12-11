#!/bin/sh
set -u

score=0
max_score=100

app_ino=""
if [ -f /srv/links/app.bin ] && [ ! -L /srv/links/app.bin ]; then
  app_ino=$(stat -c '%i' /srv/links/app.bin 2>/dev/null || true)
fi

# Check 1 (25 pts): Hard link /srv/links/release.hard shares inode with /srv/links/app.bin
c1_pass=false
c1_msg="Hard link /srv/links/release.hard does not exist."
if [ -L /srv/links/release.hard ]; then
  c1_msg="/srv/links/release.hard is a symbolic link, not a hard link."
elif [ -f /srv/links/release.hard ]; then
  hard_ino=$(stat -c '%i' /srv/links/release.hard 2>/dev/null || true)
  hard_nlink=$(stat -c '%h' /srv/links/release.hard 2>/dev/null || true)
  if [ -n "$app_ino" ] && [ "$hard_ino" = "$app_ino" ] && [ "${hard_nlink:-0}" -ge 2 ]; then
    c1_pass=true
    c1_msg="/srv/links/release.hard is a hard link sharing inode ${app_ino} with /srv/links/app.bin."
    score=$((score + 25))
  else
    c1_msg="/srv/links/release.hard does not share the same inode as /srv/links/app.bin."
  fi
fi

# Check 2 (25 pts): Symlink /srv/links/current resolves to /srv/links/releases/v2
c2_pass=false
c2_msg="Symbolic link /srv/links/current does not exist."
if [ -L /srv/links/current ]; then
  resolved=$(readlink -f /srv/links/current 2>/dev/null || true)
  if [ "$resolved" = "/srv/links/releases/v2" ] && [ -d /srv/links/current ]; then
    c2_pass=true
    c2_msg="/srv/links/current is a symbolic link resolving to /srv/links/releases/v2."
    score=$((score + 25))
  else
    c2_msg="/srv/links/current does not resolve to /srv/links/releases/v2."
  fi
elif [ -e /srv/links/current ]; then
  c2_msg="/srv/links/current exists but is not a symbolic link."
fi

# Check 3 (25 pts): Broken symlinks removed under /srv/links/broken/, valid entries preserved
c3_pass=false
c3_msg="Directory /srv/links/broken is missing."
if [ -d /srv/links/broken ]; then
  broken_left=$(find /srv/links/broken -xtype l 2>/dev/null || true)
  if [ -n "$broken_left" ]; then
    c3_msg="Broken symbolic links still exist under /srv/links/broken/."
  elif [ ! -f /srv/links/broken/keep.txt ] || [ -L /srv/links/broken/keep.txt ]; then
    c3_msg="Regular file /srv/links/broken/keep.txt was removed or modified."
  elif [ ! -L /srv/links/broken/valid-v1.lnk ] || [ ! -e /srv/links/broken/valid-v1.lnk ]; then
    c3_msg="Valid symbolic link /srv/links/broken/valid-v1.lnk was removed or broken."
  else
    c3_pass=true
    c3_msg="All broken symlinks under /srv/links/broken/ were removed while valid entries remain intact."
    score=$((score + 25))
  fi
fi

# Check 4 (25 pts): /srv/links/inode.txt contains the shared inode number
c4_pass=false
c4_msg="File /srv/links/inode.txt does not exist."
if [ -f /srv/links/inode.txt ]; then
  recorded=$(tr -d '[:space:]' < /srv/links/inode.txt 2>/dev/null || true)
  if [ -n "$app_ino" ] && [ "$recorded" = "$app_ino" ]; then
    c4_pass=true
    c4_msg="/srv/links/inode.txt matches the shared inode number ${app_ino}."
    score=$((score + 25))
  else
    c4_msg="/srv/links/inode.txt does not contain the expected inode number of /srv/links/app.bin."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Hard link /srv/links/release.hard shares inode","passed":%s,"weight":25,"message":"%s"},{"name":"Symlink /srv/links/current points to v2 release","passed":%s,"weight":25,"message":"%s"},{"name":"Broken symlinks removed safely under /srv/links/broken","passed":%s,"weight":25,"message":"%s"},{"name":"Shared inode recorded in /srv/links/inode.txt","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
