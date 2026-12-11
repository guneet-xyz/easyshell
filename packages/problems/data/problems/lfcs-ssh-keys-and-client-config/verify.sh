#!/bin/sh
set -u

score=0
max_score=100

SSH_DIR=/home/deployops/.ssh
PRIV=$SSH_DIR/id_ed25519
PUB=$SSH_DIR/id_ed25519.pub
AUTH=$SSH_DIR/authorized_keys
CFG=$SSH_DIR/config

# Check 1 (25 pts): .ssh dir (0700), private key (0600), public key (0644), owned deployops:deployops
c1_pass=false
c1_msg="/home/deployops/.ssh or key files are missing."
if [ -d "$SSH_DIR" ] && [ -f "$PRIV" ] && [ -f "$PUB" ]; then
  d_own=$(stat -c '%U:%G' "$SSH_DIR" 2>/dev/null || true)
  d_mod=$(stat -c '%a' "$SSH_DIR" 2>/dev/null || true)
  k_own=$(stat -c '%U:%G' "$PRIV" 2>/dev/null || true)
  k_mod=$(stat -c '%a' "$PRIV" 2>/dev/null || true)
  p_own=$(stat -c '%U:%G' "$PUB" 2>/dev/null || true)
  p_mod=$(stat -c '%a' "$PUB" 2>/dev/null || true)
  if [ "$d_own" != "deployops:deployops" ] || [ "$d_mod" != "700" ]; then
    c1_msg="/home/deployops/.ssh must be owned by deployops:deployops with mode 0700."
  elif [ "$k_own" != "deployops:deployops" ] || [ "$k_mod" != "600" ]; then
    c1_msg="/home/deployops/.ssh/id_ed25519 must be owned by deployops:deployops with mode 0600."
  elif [ "$p_own" != "deployops:deployops" ] || [ "$p_mod" != "644" ]; then
    c1_msg="/home/deployops/.ssh/id_ed25519.pub must be owned by deployops:deployops with mode 0644."
  else
    c1_pass=true
    c1_msg="SSH directory and keypair have correct ownership and strict permissions."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): Valid passphrase-less ed25519 keypair matching .pub
c2_pass=false
c2_msg="Keypair is not a valid passphrase-less ed25519 pair."
derived_key=""
if [ -f "$PRIV" ] && [ -f "$PUB" ]; then
  derived=$(ssh-keygen -y -P "" -f "$PRIV" </dev/null 2>/dev/null || true)
  derived_key=$(printf '%s\n' "$derived" | awk '{print $1 " " $2}')
  pub_key=$(awk '{print $1 " " $2; exit}' "$PUB" 2>/dev/null || true)
  case "$derived_key" in
    "ssh-ed25519 "*)
      if [ -n "$pub_key" ] && [ "$derived_key" = "$pub_key" ]; then
        c2_pass=true
        c2_msg="Valid passphrase-less ed25519 keypair verified."
        score=$((score + 25))
      else
        c2_msg="Public key file does not match private key /home/deployops/.ssh/id_ed25519."
      fi
      ;;
    *)
      c2_msg="Private key must be a passphrase-less ed25519 key."
      ;;
  esac
fi

# Check 3 (25 pts): authorized_keys (0600, deployops:deployops) contains public key
c3_pass=false
c3_msg="/home/deployops/.ssh/authorized_keys is missing or does not authorize the generated key."
if [ -f "$AUTH" ]; then
  a_own=$(stat -c '%U:%G' "$AUTH" 2>/dev/null || true)
  a_mod=$(stat -c '%a' "$AUTH" 2>/dev/null || true)
  if [ "$a_own" != "deployops:deployops" ] || [ "$a_mod" != "600" ]; then
    c3_msg="/home/deployops/.ssh/authorized_keys must be owned by deployops:deployops with mode 0600."
  elif [ -n "$derived_key" ] && grep -Fq "$derived_key" "$AUTH" 2>/dev/null; then
    c3_pass=true
    c3_msg="authorized_keys (0600, deployops:deployops) authorizes the generated ed25519 public key."
    score=$((score + 25))
  else
    c3_msg="/home/deployops/.ssh/authorized_keys does not contain the generated ed25519 public key."
  fi
fi

# Check 4 (25 pts): ~/.ssh/config (0600, deployops:deployops) resolves prod-web via ssh -G
c4_pass=false
c4_msg="/home/deployops/.ssh/config is missing or prod-web alias does not match requirements."
if [ -f "$CFG" ]; then
  c_own=$(stat -c '%U:%G' "$CFG" 2>/dev/null || true)
  c_mod=$(stat -c '%a' "$CFG" 2>/dev/null || true)
  if [ "$c_own" != "deployops:deployops" ] || [ "$c_mod" != "600" ]; then
    c4_msg="/home/deployops/.ssh/config must be owned by deployops:deployops with mode 0600."
  else
    ssh_g=$(su -s /bin/sh deployops -c 'ssh -G prod-web' 2>/dev/null || true)
    if printf '%s\n' "$ssh_g" | grep -Eq '^hostname 10\.50\.0\.12$' && \
       printf '%s\n' "$ssh_g" | grep -Eq '^user deployops$' && \
       printf '%s\n' "$ssh_g" | grep -Eq '^port 2222$' && \
       printf '%s\n' "$ssh_g" | grep -Eq '^identityfile (~|/home/deployops)/\.ssh/id_ed25519$'; then
      c4_pass=true
      c4_msg="SSH client config (0600) resolves prod-web to deployops@10.50.0.12:2222 with id_ed25519."
      score=$((score + 25))
    else
      c4_msg="ssh -G prod-web did not resolve HostName 10.50.0.12, User deployops, Port 2222, IdentityFile ~/.ssh/id_ed25519."
    fi
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":".ssh directory and keypair ownership/permissions","passed":%s,"weight":25,"message":"%s"},{"name":"Valid passphrase-less ed25519 keypair","passed":%s,"weight":25,"message":"%s"},{"name":"Public key authorized in authorized_keys","passed":%s,"weight":25,"message":"%s"},{"name":"SSH client config Host prod-web","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
