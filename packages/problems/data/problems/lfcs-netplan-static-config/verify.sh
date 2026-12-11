#!/bin/sh
set -u

score=0
max_score=100

CFG=/etc/netplan/60-static-lan.yaml

# Check 1 (20 pts): File exists, root:root, mode 0600, valid YAML dict
c1_pass=false
c1_msg="/etc/netplan/60-static-lan.yaml does not exist."
yaml_ok=false
if [ -f "$CFG" ] && [ ! -L "$CFG" ]; then
  own=$(stat -c '%U:%G' "$CFG" 2>/dev/null || true)
  mod=$(stat -c '%a' "$CFG" 2>/dev/null || true)
  if python3 -c '
import sys, yaml
with open(sys.argv[1], "r", encoding="utf-8") as f:
    data = yaml.safe_load(f)
sys.exit(0 if isinstance(data, dict) else 1)
' "$CFG" >/dev/null 2>&1; then
    yaml_ok=true
  fi
  if [ "$own" != "root:root" ]; then
    c1_msg="/etc/netplan/60-static-lan.yaml must be owned by root:root."
  elif [ "$mod" != "600" ]; then
    c1_msg="/etc/netplan/60-static-lan.yaml must have mode 0600 (got ${mod})."
  elif [ "$yaml_ok" != "true" ]; then
    c1_msg="/etc/netplan/60-static-lan.yaml is not valid YAML."
  else
    c1_pass=true
    c1_msg="/etc/netplan/60-static-lan.yaml (0600, root:root) is valid YAML."
    score=$((score + 20))
  fi
fi

# Check 2 (20 pts): network.version == 2 and eth0.dhcp4 is False
c2_pass=false
c2_msg="Netplan version 2 or eth0 dhcp4: false is not configured."
if [ "$yaml_ok" = "true" ]; then
  if python3 -c '
import sys, yaml
with open(sys.argv[1], "r", encoding="utf-8") as f:
    d = yaml.safe_load(f)
net = d.get("network") if isinstance(d, dict) else None
eth0 = net.get("ethernets", {}).get("eth0") if isinstance(net, dict) and isinstance(net.get("ethernets"), dict) else None
ok = isinstance(net, dict) and net.get("version") == 2 and isinstance(eth0, dict) and (eth0.get("dhcp4") is False)
sys.exit(0 if ok else 1)
' "$CFG" >/dev/null 2>&1; then
    c2_pass=true
    c2_msg="Netplan v2 and eth0 dhcp4: false are configured."
    score=$((score + 20))
  fi
fi

# Check 3 (20 pts): eth0 addresses includes 192.168.50.25/24
c3_pass=false
c3_msg="eth0 addresses does not include 192.168.50.25/24."
if [ "$yaml_ok" = "true" ]; then
  if python3 -c '
import sys, yaml
with open(sys.argv[1], "r", encoding="utf-8") as f:
    d = yaml.safe_load(f)
eth0 = (d or {}).get("network", {}).get("ethernets", {}).get("eth0", {})
addrs = eth0.get("addresses") if isinstance(eth0, dict) else None
ok = isinstance(addrs, list) and "192.168.50.25/24" in addrs
sys.exit(0 if ok else 1)
' "$CFG" >/dev/null 2>&1; then
    c3_pass=true
    c3_msg="eth0 static address 192.168.50.25/24 is configured."
    score=$((score + 20))
  fi
fi

# Check 4 (20 pts): eth0 routes includes default route via 192.168.50.1
c4_pass=false
c4_msg="eth0 routes does not define a default route via 192.168.50.1."
if [ "$yaml_ok" = "true" ]; then
  if python3 -c '
import sys, yaml
with open(sys.argv[1], "r", encoding="utf-8") as f:
    d = yaml.safe_load(f)
eth0 = (d or {}).get("network", {}).get("ethernets", {}).get("eth0", {})
routes = eth0.get("routes") if isinstance(eth0, dict) else None
ok = isinstance(routes, list) and any(
    isinstance(r, dict) and r.get("to") in ("default", "0.0.0.0/0") and r.get("via") == "192.168.50.1"
    for r in routes
)
sys.exit(0 if ok else 1)
' "$CFG" >/dev/null 2>&1; then
    c4_pass=true
    c4_msg="eth0 default route via 192.168.50.1 is configured using routes."
    score=$((score + 20))
  fi
fi

# Check 5 (20 pts): nameservers has 1.1.1.1, 9.9.9.9 and search corp.internal
c5_pass=false
c5_msg="eth0 nameservers must include 1.1.1.1, 9.9.9.9, and search domain corp.internal."
if [ "$yaml_ok" = "true" ]; then
  if python3 -c '
import sys, yaml
with open(sys.argv[1], "r", encoding="utf-8") as f:
    d = yaml.safe_load(f)
eth0 = (d or {}).get("network", {}).get("ethernets", {}).get("eth0", {})
ns = eth0.get("nameservers") if isinstance(eth0, dict) else None
addrs = ns.get("addresses") if isinstance(ns, dict) else None
search = ns.get("search") if isinstance(ns, dict) else None
ok = (
    isinstance(addrs, list) and "1.1.1.1" in addrs and "9.9.9.9" in addrs
    and isinstance(search, list) and "corp.internal" in search
)
sys.exit(0 if ok else 1)
' "$CFG" >/dev/null 2>&1; then
    c5_pass=true
    c5_msg="eth0 nameservers (1.1.1.1, 9.9.9.9) and search domain corp.internal are configured."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Valid YAML at /etc/netplan/60-static-lan.yaml (0600, root:root)","passed":%s,"weight":20,"message":"%s"},{"name":"Netplan version 2 and dhcp4 false on eth0","passed":%s,"weight":20,"message":"%s"},{"name":"Static address 192.168.50.25/24 configured","passed":%s,"weight":20,"message":"%s"},{"name":"Default route via 192.168.50.1 configured","passed":%s,"weight":20,"message":"%s"},{"name":"Nameservers 1.1.1.1, 9.9.9.9 and search corp.internal","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
