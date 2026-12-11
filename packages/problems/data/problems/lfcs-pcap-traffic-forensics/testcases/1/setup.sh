#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/captures
mkdir -p /srv/captures

python3 - <<'PYEOF'
import socket
import struct


def checksum(data: bytes) -> int:
    if len(data) % 2 == 1:
        data += b"\x00"
    total = 0
    for i in range(0, len(data), 2):
        total += (data[i] << 8) + data[i + 1]
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return (~total) & 0xFFFF


def build_ipv4_header(src_ip: str, dst_ip: str, proto: int, payload_len: int, ident: int) -> bytes:
    src = socket.inet_aton(src_ip)
    dst = socket.inet_aton(dst_ip)
    total_len = 20 + payload_len
    hdr_no_csum = struct.pack(
        "!BBHHHBBH4s4s",
        0x45,
        0,
        total_len,
        ident & 0xFFFF,
        0x4000,
        64,
        proto,
        0,
        src,
        dst,
    )
    csum = checksum(hdr_no_csum)
    return struct.pack(
        "!BBHHHBBH4s4s",
        0x45,
        0,
        total_len,
        ident & 0xFFFF,
        0x4000,
        64,
        proto,
        csum,
        src,
        dst,
    )


def build_tcp_frame(src_ip: str, sport: int, dst_ip: str, dport: int, seq: int, ident: int) -> bytes:
    eth = b"\x02\x00\x00\x00\x00\x02\x02\x00\x00\x00\x00\x01\x08\x00"
    tcp_no_csum = struct.pack(
        "!HHLLBBHHH",
        sport,
        dport,
        seq,
        0,
        0x50,
        0x02,  # SYN
        64240,
        0,
        0,
    )
    pseudo = struct.pack(
        "!4s4sBBH",
        socket.inet_aton(src_ip),
        socket.inet_aton(dst_ip),
        0,
        6,
        len(tcp_no_csum),
    )
    tcp_csum = checksum(pseudo + tcp_no_csum)
    tcp = struct.pack(
        "!HHLLBBHHH",
        sport,
        dport,
        seq,
        0,
        0x50,
        0x02,
        64240,
        tcp_csum,
        0,
    )
    ip = build_ipv4_header(src_ip, dst_ip, 6, len(tcp), ident)
    return eth + ip + tcp


def build_udp_frame(src_ip: str, sport: int, dst_ip: str, dport: int, payload: bytes, ident: int) -> bytes:
    eth = b"\x02\x00\x00\x00\x00\x03\x02\x00\x00\x00\x00\x02\x08\x00"
    udp_len = 8 + len(payload)
    udp = struct.pack("!HHHH", sport, dport, udp_len, 0) + payload
    ip = build_ipv4_header(src_ip, dst_ip, 17, len(udp), ident)
    return eth + ip + udp


frames = []
# Deterministic interleaved packet schedule:
#   37 packets: 192.0.2.44 -> 10.40.0.15:8443 (TCP SYN burst)
#    9 packets: 198.51.100.12 -> 10.40.0.15:443 (TCP)
#    5 packets: 203.0.113.8 -> 10.40.0.15:22 (TCP)
#    4 packets: 10.40.0.15 -> 10.40.0.2:53 (UDP)
ident = 1000
for i in range(37):
    frames.append(build_tcp_frame("192.0.2.44", 41000 + i, "10.40.0.15", 8443, 100000 + i * 10, ident))
    ident += 1
    if i < 9:
        frames.append(build_tcp_frame("198.51.100.12", 52000 + i, "10.40.0.15", 443, 200000 + i, ident))
        ident += 1
    if i < 5:
        frames.append(build_tcp_frame("203.0.113.8", 61000 + i, "10.40.0.15", 22, 300000 + i, ident))
        ident += 1
    if i < 4:
        frames.append(build_udp_frame("10.40.0.15", 53000 + i, "10.40.0.2", 53, b"\x12\x34\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00", ident))
        ident += 1

with open("/srv/captures/incident.pcap", "wb") as f:
    # Standard little-endian libpcap global header (LINKTYPE_ETHERNET = 1)
    f.write(struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1))
    base_ts = 1765454400
    for idx, frame in enumerate(frames):
        ts_sec = base_ts + (idx // 10)
        ts_usec = (idx % 10) * 100000
        f.write(struct.pack("<IIII", ts_sec, ts_usec, len(frame), len(frame)))
        f.write(frame)
PYEOF

chmod 0644 /srv/captures/incident.pcap

# Validate the generated capture with tcpdump during image build.
total_pkts=$(tcpdump -nn -r /srv/captures/incident.pcap 2>/dev/null | wc -l | tr -d '[:space:]')
match_pkts=$(tcpdump -nn -r /srv/captures/incident.pcap 'src host 192.0.2.44 and dst port 8443' 2>/dev/null | wc -l | tr -d '[:space:]')
if [ "$total_pkts" != "55" ] || [ "$match_pkts" != "37" ]; then
  echo "Unexpected pcap counts: total=$total_pkts match=$match_pkts" >&2
  exit 1
fi
