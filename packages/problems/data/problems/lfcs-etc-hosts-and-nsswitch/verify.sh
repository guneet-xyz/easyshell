#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (25 pts): /etc/nsswitch.conf hosts line has files before dns
c1_pass=false
c1_msg="/etc/nsswitch.conf hosts line does not list files before dns."
hosts_line=$(grep -E '^[[:space:]]*hosts:' /etc/nsswitch.conf 2>/dev/null | head -n 1 || true)
if [ -n "$hosts_line" ]; then
  if printf '%s\n' "$hosts_line" | awk '{
    f = 0; d = 0;
    for (i = 2; i <= NF; i++) {
      if ($i == "files" && f == 0) f = i;
      if ($i == "dns" && d == 0) d = i;
    }
    exit (f > 0 && d > 0 && f < d) ? 0 : 1
  }'; then
    c1_pass=true
    c1_msg="/etc/nsswitch.conf resolves files before dns for hosts."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): 10.20.30.10 -> db.internal and db
c2_pass=false
c2_msg="db.internal / db does not resolve to 10.20.30.10."
db_fqdn=$(getent hosts db.internal 2>/dev/null | awk '{print $1; exit}' || true)
db_short=$(getent hosts db 2>/dev/null | awk '{print $1; exit}' || true)
if [ "$db_fqdn" = "10.20.30.10" ] && [ "$db_short" = "10.20.30.10" ]; then
  c2_pass=true
  c2_msg="db.internal and db resolve to 10.20.30.10."
  score=$((score + 25))
elif [ "$db_fqdn" = "10.20.30.10" ]; then
  c2_msg="db.internal resolves to 10.20.30.10, but short alias db is missing."
fi

# Check 3 (25 pts): 10.20.30.20 -> cache.internal and cache
c3_pass=false
c3_msg="cache.internal / cache does not resolve to 10.20.30.20."
cache_fqdn=$(getent hosts cache.internal 2>/dev/null | awk '{print $1; exit}' || true)
cache_short=$(getent hosts cache 2>/dev/null | awk '{print $1; exit}' || true)
if [ "$cache_fqdn" = "10.20.30.20" ] && [ "$cache_short" = "10.20.30.20" ]; then
  c3_pass=true
  c3_msg="cache.internal and cache resolve to 10.20.30.20."
  score=$((score + 25))
elif [ "$cache_fqdn" = "10.20.30.20" ]; then
  c3_msg="cache.internal resolves to 10.20.30.20, but short alias cache is missing."
fi

# Check 4 (25 pts): stale api.internal entry removed, api.internal -> 127.0.0.1, localhost intact
c4_pass=false
c4_msg="api.internal does not resolve cleanly to 127.0.0.1."
stale_present=false
if grep -Eq '^[[:space:]]*198\.51\.100\.99[[:space:]]' /etc/hosts 2>/dev/null; then
  stale_present=true
fi
api_ip=$(getent hosts api.internal 2>/dev/null | awk '{print $1; exit}' || true)
local_ok=false
if grep -Eq '^[[:space:]]*127\.0\.0\.1[[:space:]].*\blocalhost\b' /etc/hosts 2>/dev/null && \
   getent hosts localhost >/dev/null 2>&1; then
  local_ok=true
fi
if [ "$stale_present" = "true" ]; then
  c4_msg="Stale 198.51.100.99 entry for api.internal is still present in /etc/hosts."
elif [ "$local_ok" != "true" ]; then
  c4_msg="127.0.0.1 localhost mapping is missing from /etc/hosts."
elif [ "$api_ip" = "127.0.0.1" ]; then
  c4_pass=true
  c4_msg="Stale entry removed and api.internal resolves to 127.0.0.1."
  score=$((score + 25))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/nsswitch.conf resolves files before dns","passed":%s,"weight":25,"message":"%s"},{"name":"db.internal and db resolve to 10.20.30.10","passed":%s,"weight":25,"message":"%s"},{"name":"cache.internal and cache resolve to 10.20.30.20","passed":%s,"weight":25,"message":"%s"},{"name":"Stale api.internal removed and mapped to 127.0.0.1","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
