#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (20 pts): sshd -t passes
c1_pass=false
c1_msg="OpenSSH configuration test (sshd -t) failed."
eff=""
if sshd -t >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="OpenSSH configuration syntax is valid (sshd -t passed)."
  score=$((score + 20))
  eff=$(sshd -T 2>/dev/null || true)
fi

# Check 2 (20 pts): Effective Port is 2222 only (not 22)
c2_pass=false
c2_msg="Effective sshd port is not set exclusively to 2222."
if [ "$c1_pass" = "true" ]; then
  if printf '%s\n' "$eff" | grep -Eq '^port 2222$' && ! printf '%s\n' "$eff" | grep -Eq '^port 22$'; then
    c2_pass=true
    c2_msg="Effective sshd port is 2222."
    score=$((score + 20))
  elif printf '%s\n' "$eff" | grep -Eq '^port 22$'; then
    c2_msg="Effective sshd configuration still includes port 22."
  fi
fi

# Check 3 (20 pts): PermitRootLogin no and PasswordAuthentication no
c3_pass=false
c3_msg="PermitRootLogin and PasswordAuthentication are not both set to no."
if [ "$c1_pass" = "true" ]; then
  if printf '%s\n' "$eff" | grep -Eq '^permitrootlogin no$' && printf '%s\n' "$eff" | grep -Eq '^passwordauthentication no$'; then
    c3_pass=true
    c3_msg="PermitRootLogin no and PasswordAuthentication no are active."
    score=$((score + 20))
  fi
fi

# Check 4 (20 pts): PubkeyAuthentication yes and MaxAuthTries 3
c4_pass=false
c4_msg="PubkeyAuthentication yes and/or MaxAuthTries 3 not active."
if [ "$c1_pass" = "true" ]; then
  if printf '%s\n' "$eff" | grep -Eq '^pubkeyauthentication yes$' && printf '%s\n' "$eff" | grep -Eq '^maxauthtries 3$'; then
    c4_pass=true
    c4_msg="PubkeyAuthentication yes and MaxAuthTries 3 are active."
    score=$((score + 20))
  fi
fi

# Check 5 (20 pts): AllowUsers deployops
c5_pass=false
c5_msg="AllowUsers is not restricted to deployops."
if [ "$c1_pass" = "true" ]; then
  if printf '%s\n' "$eff" | grep -Eq '^allowusers deployops$'; then
    c5_pass=true
    c5_msg="AllowUsers is restricted to deployops."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"sshd -t syntax validation","passed":%s,"weight":20,"message":"%s"},{"name":"Effective Port 2222","passed":%s,"weight":20,"message":"%s"},{"name":"Root and password auth disabled","passed":%s,"weight":20,"message":"%s"},{"name":"PubkeyAuthentication yes and MaxAuthTries 3","passed":%s,"weight":20,"message":"%s"},{"name":"AllowUsers deployops enforced","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
