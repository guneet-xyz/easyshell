#!/bin/sh
set -u

score=0
max_score=100

SWAP_FILE="/srv/swap/app.swap"
SPARSE_IMG="/srv/images/disk.img"
FSTAB="/etc/fstab"

# Check 1 (20 pts): /srv/swap/app.swap is exactly 64 MiB and non-sparse
c1_pass=false
c1_msg="Swapfile /srv/swap/app.swap does not exist."
if [ -f "$SWAP_FILE" ]; then
  sw_size=$(stat -c '%s' "$SWAP_FILE" 2>/dev/null || echo 0)
  sw_blocks=$(stat -c '%b' "$SWAP_FILE" 2>/dev/null || echo 0)
  if [ "$sw_size" != "67108864" ]; then
    c1_msg="/srv/swap/app.swap must be exactly 64 MiB (67108864 bytes), found ${sw_size} bytes."
  elif [ "$sw_blocks" -lt 131072 ] 2>/dev/null; then
    c1_msg="/srv/swap/app.swap appears sparse (${sw_blocks} 512-byte blocks allocated); use dd or fallocate instead of truncate."
  else
    c1_pass=true
    c1_msg="/srv/swap/app.swap is a fully allocated 64 MiB non-sparse file (${sw_blocks} blocks)."
    score=$((score + 20))
  fi
fi

# Check 2 (20 pts): /srv/swap/app.swap has 0600 permissions and root:root ownership
c2_pass=false
c2_msg="Swapfile /srv/swap/app.swap does not exist."
if [ -f "$SWAP_FILE" ]; then
  sw_mode=$(stat -c '%a' "$SWAP_FILE" 2>/dev/null || true)
  sw_owner=$(stat -c '%U:%G' "$SWAP_FILE" 2>/dev/null || true)
  if [ "$sw_mode" = "600" ] && [ "$sw_owner" = "root:root" ]; then
    c2_pass=true
    c2_msg="/srv/swap/app.swap has secure permissions 0600 and root:root ownership."
    score=$((score + 20))
  else
    c2_msg="/srv/swap/app.swap must have mode 0600 and owner root:root (found mode ${sw_mode}, owner ${sw_owner})."
  fi
fi

# Check 3 (20 pts): /srv/swap/app.swap has a valid Linux swap signature
c3_pass=false
c3_msg="Swapfile /srv/swap/app.swap does not exist."
if [ -f "$SWAP_FILE" ]; then
  sw_type=$(blkid -o value -s TYPE "$SWAP_FILE" 2>/dev/null || true)
  if [ "$sw_type" = "swap" ]; then
    c3_pass=true
    c3_msg="blkid confirms /srv/swap/app.swap contains a valid Linux swap signature."
    score=$((score + 20))
  else
    c3_msg="/srv/swap/app.swap does not have a valid swap signature (run mkswap /srv/swap/app.swap)."
  fi
fi

# Check 4 (20 pts): /etc/fstab contains valid '/srv/swap/app.swap none swap sw 0 0' entry
c4_pass=false
c4_msg="/etc/fstab does not contain a valid swap entry for /srv/swap/app.swap."
if [ -f "$FSTAB" ]; then
  fstab_ok=$(awk '
    /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
    NF == 6 && $1 == "/srv/swap/app.swap" && $2 == "none" && $3 == "swap" && $4 == "sw" && $5 == "0" && $6 == "0" { found = 1 }
    END { print found + 0 }
  ' "$FSTAB" 2>/dev/null)
  if [ "$fstab_ok" = "1" ]; then
    c4_pass=true
    c4_msg="/etc/fstab contains persistent entry: /srv/swap/app.swap none swap sw 0 0."
    score=$((score + 20))
  else
    c4_msg="/etc/fstab must contain the exact 6-field entry: /srv/swap/app.swap none swap sw 0 0."
  fi
fi

# Check 5 (20 pts): /srv/images/disk.img is a 512 MiB sparse file (size=536870912, blocks=0)
c5_pass=false
c5_msg="Sparse image /srv/images/disk.img does not exist."
if [ -f "$SPARSE_IMG" ]; then
  img_size=$(stat -c '%s' "$SPARSE_IMG" 2>/dev/null || echo 0)
  img_blocks=$(stat -c '%b' "$SPARSE_IMG" 2>/dev/null || echo 1)
  if [ "$img_size" != "536870912" ]; then
    c5_msg="/srv/images/disk.img apparent size must be 512 MiB (536870912 bytes), found ${img_size} bytes."
  elif [ "$img_blocks" != "0" ]; then
    c5_msg="/srv/images/disk.img must be sparse with 0 allocated blocks (found ${img_blocks} blocks); use truncate -s 512M."
  else
    c5_pass=true
    c5_msg="/srv/images/disk.img is a 512 MiB sparse file with 0 allocated blocks."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Non-sparse 64 MiB swapfile allocated","passed":%s,"weight":20,"message":"%s"},{"name":"Swapfile permissions are 0600 (root:root)","passed":%s,"weight":20,"message":"%s"},{"name":"Valid Linux swap signature formatted with mkswap","passed":%s,"weight":20,"message":"%s"},{"name":"Persistent swap entry added to /etc/fstab","passed":%s,"weight":20,"message":"%s"},{"name":"512 MiB sparse disk image has 0 allocated blocks","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
