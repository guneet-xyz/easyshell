#!/bin/sh
set -u

score=0
max_score=100

SCRIPT=/usr/local/bin/check-targets.sh
LOG=/var/log/target-health.log

tmp_dir=$(mktemp -d)
trap 'rm -rf "$tmp_dir"' EXIT

# Check 1 (20 pts): Script exists, mode 0755, valid Bash shebang, passes bash -n
c1_pass=false
c1_msg="Script /usr/local/bin/check-targets.sh does not exist."
if [ -f "$SCRIPT" ] && [ ! -L "$SCRIPT" ]; then
  mode=$(stat -c '%a' "$SCRIPT" 2>/dev/null || true)
  shebang=$(head -n 1 "$SCRIPT" 2>/dev/null || true)
  if [ "$mode" != "755" ]; then
    c1_msg="/usr/local/bin/check-targets.sh must have permissions 0755."
  elif [ "$shebang" != "#!/usr/bin/env bash" ] && [ "$shebang" != "#!/bin/bash" ]; then
    c1_msg="/usr/local/bin/check-targets.sh must start with #!/usr/bin/env bash or #!/bin/bash."
  elif ! bash -n "$SCRIPT" >/dev/null 2>&1; then
    c1_msg="/usr/local/bin/check-targets.sh failed bash -n syntax validation."
  else
    c1_pass=true
    c1_msg="/usr/local/bin/check-targets.sh (0755) has a valid Bash shebang and clean syntax."
    score=$((score + 20))
  fi
fi

# Baseline log line count before running verification invocations
log_before=0
if [ -f "$LOG" ]; then
  log_before=$(wc -l < "$LOG" | tr -d '[:space:]')
fi

# Check 2 (20 pts): Default config /etc/health/targets.conf produces expected stdout and exit 1
c2_pass=false
c2_msg="Script is not executable; skipped default config test."
log_after_1=0
log_line_1=""
if [ "$c1_pass" = "true" ]; then
  out1=$("$SCRIPT" 2>/dev/null)
  rc1=$?
  exp1=$(printf 'OK app-config\nOK metrics-dump\nFAIL empty-check')
  if [ -f "$LOG" ]; then
    log_after_1=$(wc -l < "$LOG" | tr -d '[:space:]')
    log_line_1=$(tail -n 1 "$LOG" 2>/dev/null || true)
  fi
  if [ "$rc1" -ne 1 ]; then
    c2_msg="Default config run expected exit code 1 (got ${rc1})."
  elif [ "$out1" != "$exp1" ]; then
    c2_msg="Default config stdout did not match expected OK/FAIL lines (also check comment and blank line skipping)."
  else
    c2_pass=true
    c2_msg="Default config /etc/health/targets.conf printed expected OK/FAIL lines and exited 1."
    score=$((score + 20))
  fi
fi

# Check 3 (20 pts): Custom all-passing config (with exact min_bytes boundary, blanks, comments) exits 0
c3_pass=false
c3_msg="Script is not executable; skipped all-passing config test."
log_after_2=0
log_line_2=""
if [ "$c1_pass" = "true" ]; then
  truncate -s 32 "$tmp_dir/exact.dat"
  truncate -s 128 "$tmp_dir/big.dat"
  cat <<EOF > "$tmp_dir/pass.conf"
# All-passing temporary config

  # Indented comment
exact-size:$tmp_dir/exact.dat:32
bigger-file:$tmp_dir/big.dat:64
EOF
  out2=$("$SCRIPT" "$tmp_dir/pass.conf" 2>/dev/null)
  rc2=$?
  exp2=$(printf 'OK exact-size\nOK bigger-file')
  if [ -f "$LOG" ]; then
    log_after_2=$(wc -l < "$LOG" | tr -d '[:space:]')
    log_line_2=$(tail -n 1 "$LOG" 2>/dev/null || true)
  fi
  if [ "$rc2" -ne 0 ]; then
    c3_msg="All-passing custom config expected exit code 0 (got ${rc2})."
  elif [ "$out2" != "$exp2" ]; then
    c3_msg="All-passing custom config stdout did not match expected OK lines (verify \$1 support and >= min_bytes boundary)."
  else
    c3_pass=true
    c3_msg="Custom all-passing config (including exact min_bytes boundary) printed OK lines and exited 0."
    score=$((score + 20))
  fi
fi

# Check 4 (20 pts): Custom failing config (missing file + undersized file + valid file) exits 1
c4_pass=false
c4_msg="Script is not executable; skipped failing config test."
log_after_3=0
log_line_3=""
if [ "$c1_pass" = "true" ]; then
  truncate -s 5 "$tmp_dir/short.dat"
  truncate -s 50 "$tmp_dir/good.dat"
  cat <<EOF > "$tmp_dir/fail.conf"
# Failing temporary config
missing-target:$tmp_dir/does-not-exist.dat:10
too-small:$tmp_dir/short.dat:25

good-target:$tmp_dir/good.dat:50
EOF
  out3=$("$SCRIPT" "$tmp_dir/fail.conf" 2>/dev/null)
  rc3=$?
  exp3=$(printf 'FAIL missing-target\nFAIL too-small\nOK good-target')
  if [ -f "$LOG" ]; then
    log_after_3=$(wc -l < "$LOG" | tr -d '[:space:]')
    log_line_3=$(tail -n 1 "$LOG" 2>/dev/null || true)
  fi
  if [ "$rc3" -ne 1 ]; then
    c4_msg="Failing custom config expected exit code 1 (got ${rc3})."
  elif [ "$out3" != "$exp3" ]; then
    c4_msg="Failing custom config stdout did not match expected FAIL/OK lines."
  else
    c4_pass=true
    c4_msg="Custom failing config detected missing and undersized targets and exited 1."
    score=$((score + 20))
  fi
fi

# Check 5 (20 pts): /var/log/target-health.log appends one summary line per run with passed/failed counts
c5_pass=false
c5_msg="Log file /var/log/target-health.log was not written."
if [ "$c1_pass" = "true" ] && [ -f "$LOG" ]; then
  exp_l1=$((log_before + 1))
  exp_l2=$((log_before + 2))
  exp_l3=$((log_before + 3))
  if [ "$log_after_1" -ne "$exp_l1" ] || [ "$log_after_2" -ne "$exp_l2" ] || [ "$log_after_3" -ne "$exp_l3" ]; then
    c5_msg="/var/log/target-health.log must append exactly one summary line per run (do not overwrite with >)."
  elif ! printf '%s\n' "$log_line_1" | grep -Eq 'passed=2.*failed=1|failed=1.*passed=2'; then
    c5_msg="Summary line for default run must record passed=2 and failed=1."
  elif ! printf '%s\n' "$log_line_2" | grep -Eq 'passed=2.*failed=0|failed=0.*passed=2'; then
    c5_msg="Summary line for all-passing run must record passed=2 and failed=0."
  elif ! printf '%s\n' "$log_line_3" | grep -Eq 'passed=1.*failed=2|failed=2.*passed=1'; then
    c5_msg="Summary line for failing run must record passed=1 and failed=2."
  else
    c5_pass=true
    c5_msg="/var/log/target-health.log appended accurate summary lines on every run."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Executable Bash script at /usr/local/bin/check-targets.sh","passed":%s,"weight":20,"message":"%s"},{"name":"Default /etc/health/targets.conf check and exit code","passed":%s,"weight":20,"message":"%s"},{"name":"Custom all-passing config and boundary check","passed":%s,"weight":20,"message":"%s"},{"name":"Custom failing config (missing and undersized)","passed":%s,"weight":20,"message":"%s"},{"name":"Append-only summary logging in /var/log/target-health.log","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
