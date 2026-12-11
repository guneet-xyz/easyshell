#!/bin/sh
set -u

score=0
max_score=100

check_file_perm() {
  _path="$1"
  _exp_owner="$2"
  _exp_mode="$3"
  if [ ! -e "$_path" ] || [ -L "$_path" ]; then
    return 1
  fi
  _owner=$(stat -c '%U:%G' "$_path" 2>/dev/null || true)
  _mode=$(stat -c '%a' "$_path" 2>/dev/null || true)
  [ "$_owner" = "$_exp_owner" ] && [ "$_mode" = "$_exp_mode" ]
}

# Check 1 (20 pts): /etc/passwd is root:root 0644
c1_pass=false
c1_msg="/etc/passwd must be owned by root:root with mode 0644."
if check_file_perm /etc/passwd root:root 644; then
  c1_pass=true
  c1_msg="/etc/passwd is owned by root:root with mode 0644."
  score=$((score + 20))
fi

# Check 2 (20 pts): /etc/shadow is root:shadow 0640
c2_pass=false
c2_msg="/etc/shadow must be owned by root:shadow with mode 0640."
if check_file_perm /etc/shadow root:shadow 640; then
  c2_pass=true
  c2_msg="/etc/shadow is owned by root:shadow with mode 0640."
  score=$((score + 20))
fi

# Check 3 (20 pts): /etc/gshadow is root:shadow 0640
c3_pass=false
c3_msg="/etc/gshadow must be owned by root:shadow with mode 0640."
if check_file_perm /etc/gshadow root:shadow 640; then
  c3_pass=true
  c3_msg="/etc/gshadow is owned by root:shadow with mode 0640."
  score=$((score + 20))
fi

# Check 4 (20 pts): /home/dana is dana:dana 0750
c4_pass=false
c4_msg="/home/dana must be owned by dana:dana with mode 0750."
if [ -d /home/dana ] && check_file_perm /home/dana dana:dana 750; then
  c4_pass=true
  c4_msg="/home/dana is owned by dana:dana with mode 0750."
  score=$((score + 20))
fi

# Check 5 (20 pts): All unowned files under /srv/data reassigned to dana:dana without clobbering root:root files
c5_pass=false
c5_msg="Orphaned files under /srv/data were not properly reassigned."
if [ -d /srv/data ]; then
  _orphans=$(find /srv/data \( -nouser -o -nogroup \) 2>/dev/null || true)
  if [ -n "$_orphans" ]; then
    c5_msg="Unowned files (-nouser or -nogroup) still exist under /srv/data."
  elif [ ! -f /srv/data/README.md ] || [ "$(stat -c '%U:%G' /srv/data/README.md 2>/dev/null || true)" != "root:root" ]; then
    c5_msg="/srv/data/README.md must remain owned by root:root (do not blindly chown -R /srv/data)."
  elif [ ! -f /srv/data/keep.txt ] || [ "$(stat -c '%U:%G' /srv/data/keep.txt 2>/dev/null || true)" != "dana:dana" ]; then
    c5_msg="/srv/data/keep.txt must remain intact and owned by dana:dana."
  elif [ ! -f /srv/data/legacy.log ] || [ "$(stat -c '%U:%G' /srv/data/legacy.log 2>/dev/null || true)" != "dana:dana" ]; then
    c5_msg="/srv/data/legacy.log must exist and be owned by dana:dana."
  elif [ ! -f /srv/data/nested/old-export.csv ] || [ "$(stat -c '%U:%G' /srv/data/nested/old-export.csv 2>/dev/null || true)" != "dana:dana" ]; then
    c5_msg="/srv/data/nested/old-export.csv must exist and be owned by dana:dana."
  elif [ ! -f /srv/data/nested/orphan.dat ] || [ "$(stat -c '%U:%G' /srv/data/nested/orphan.dat 2>/dev/null || true)" != "dana:dana" ]; then
    c5_msg="/srv/data/nested/orphan.dat must exist and be owned by dana:dana."
  else
    c5_pass=true
    c5_msg="All orphaned files under /srv/data are reassigned to dana:dana while preserving root:root files."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/passwd is root:root 0644","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/shadow is root:shadow 0640","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/gshadow is root:shadow 0640","passed":%s,"weight":20,"message":"%s"},{"name":"/home/dana is dana:dana 0750","passed":%s,"weight":20,"message":"%s"},{"name":"Orphaned /srv/data files reassigned selectively to dana:dana","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
