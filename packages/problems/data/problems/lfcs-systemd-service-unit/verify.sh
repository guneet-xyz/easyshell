#!/bin/sh
set -u

score=0
max_score=100
UNIT="/etc/systemd/system/metrics-agent.service"
LINK="/etc/systemd/system/multi-user.target.wants/metrics-agent.service"

# Helper: print key=value lines inside a specific [Section]
section_lines() {
  awk -v target="$1" '
    /^[[:space:]]*\[.*\][[:space:]]*$/ {
      s = $0
      gsub(/^[[:space:]]*\[|\][[:space:]]*$/, "", s)
      in_sec = (s == target)
      next
    }
    in_sec && !/^[[:space:]]*([#;]|$)/ {
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0)
      print $0
    }
  ' "$UNIT" 2>/dev/null
}

# Check 1 (25 pts): [Unit] section has Description and After=network-online.target
c1_pass=false
c1_msg="Unit file /etc/systemd/system/metrics-agent.service does not exist."
if [ -f "$UNIT" ]; then
  _unit_sec=$(section_lines "Unit")
  if printf '%s\n' "$_unit_sec" | grep -Eq '^Description=.+' && \
     printf '%s\n' "$_unit_sec" | grep -Eq '^After=(.*[[:space:]])?network-online\.target([[:space:]].*)?$'; then
    c1_pass=true
    c1_msg="[Unit] section defines Description and After=network-online.target."
    score=$((score + 25))
  else
    c1_msg="[Unit] section must include a non-empty Description= and After=network-online.target."
  fi
fi

# Check 2 (25 pts): [Service] section has required directives
c2_pass=false
c2_msg="Unit file /etc/systemd/system/metrics-agent.service does not exist."
if [ -f "$UNIT" ]; then
  _svc_sec=$(section_lines "Service")
  _missing=""
  printf '%s\n' "$_svc_sec" | grep -Eq '^User=metrics$' || _missing="${_missing} User=metrics"
  printf '%s\n' "$_svc_sec" | grep -Eq '^WorkingDirectory=/var/lib/metrics-agent$' || _missing="${_missing} WorkingDirectory=/var/lib/metrics-agent"
  printf '%s\n' "$_svc_sec" | grep -Eq '^ExecStart=/usr/local/bin/metrics-agent[[:space:]]+--port[[:space:]]+9105$' || _missing="${_missing} ExecStart=/usr/local/bin/metrics-agent --port 9105"
  printf '%s\n' "$_svc_sec" | grep -Eq '^Restart=on-failure$' || _missing="${_missing} Restart=on-failure"
  printf '%s\n' "$_svc_sec" | grep -Eq '^RestartSec=5s?$' || _missing="${_missing} RestartSec=5"
  if [ -z "$_missing" ]; then
    c2_pass=true
    c2_msg="[Service] section contains all required directives."
    score=$((score + 25))
  else
    c2_msg="[Service] section is missing or has incorrect directive(s):${_missing}."
  fi
fi

# Check 3 (25 pts): [Install] WantedBy=multi-user.target and symlink enabled
c3_pass=false
c3_msg="Unit is not enabled via symlink at /etc/systemd/system/multi-user.target.wants/metrics-agent.service."
if [ -f "$UNIT" ]; then
  _inst_sec=$(section_lines "Install")
  if ! printf '%s\n' "$_inst_sec" | grep -Eq '^WantedBy=(.*[[:space:]])?multi-user\.target([[:space:]].*)?$'; then
    c3_msg="[Install] section must contain WantedBy=multi-user.target."
  elif [ ! -L "$LINK" ]; then
    c3_msg="/etc/systemd/system/multi-user.target.wants/metrics-agent.service must be a symlink."
  else
    _target=$(readlink -f "$LINK" 2>/dev/null || true)
    if [ "$_target" = "$UNIT" ]; then
      c3_pass=true
      c3_msg="[Install] WantedBy=multi-user.target is configured and enabled via symlink."
      score=$((score + 25))
    else
      c3_msg="Symlink $LINK points to ${_target:-nothing}, expected $UNIT."
    fi
  fi
fi

# Check 4 (25 pts): systemd-analyze verify passes cleanly
c4_pass=false
c4_msg="systemd-analyze verify failed on /etc/systemd/system/metrics-agent.service."
if [ -f "$UNIT" ]; then
  if systemd-analyze verify "$UNIT" >/dev/null 2>&1; then
    c4_pass=true
    c4_msg="systemd-analyze verify passed with exit code 0."
    score=$((score + 25))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"[Unit] metadata and ordering","passed":%s,"weight":25,"message":"%s"},{"name":"[Service] execution and restart policy","passed":%s,"weight":25,"message":"%s"},{"name":"[Install] target and enablement symlink","passed":%s,"weight":25,"message":"%s"},{"name":"systemd-analyze verify passes","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
