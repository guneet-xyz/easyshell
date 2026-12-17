#!/usr/bin/env bash
# ==============================================================================
# Reproducibly build the custom EasyShell Firecracker guest kernel (vmlinux).
#
# Starts from Firecracker's official 6.1 microVM config and enables built-in
# (=y) kernel support for BOTH:
#   - LFCS Storage: Device Mapper / LVM, DM snapshots & thin provisioning, XFS,
#     swap, loop devices, MD / RAID1.
#   - Airgapped k3s + NetworkPolicy: xtables (comment/statistic/mark/state/
#     multiport/physdev/set), ipset (hash:ip/net/ip,port/net,port/list:set),
#     nf_tables inet (masq/redir/reject/numgen/hash), dummy, packet, overlayfs,
#     veth, bridge + br_netfilter, vxlan.
#
# Usage:
#   scripts/build-firecracker-kernel.sh [options]
#
# Options:
#   -o, --output <path>        Output kernel path (default: ./vmlinux-6.1.188)
#   -a, --arch <x86_64|arm64>  Target architecture (default: x86_64)
#   -j, --jobs <N>             Parallel make jobs (default: nproc)
#   -w, --work-dir <dir>       Scratch/build directory (auto-created & cleaned
#                              unless explicitly provided)
#       --docker               Compile inside an ephemeral Debian 13 container
#                              (auto-selected when host build deps are missing)
#       --local                Force local host compilation (no Docker)
#   -h, --help                 Show this help message
# ==============================================================================
set -euo pipefail

KERNEL_VERSION="6.1.188"
KERNEL_TARBALL_SHA256="ed4d0acb1307c235230c89efc094e210e6290593f94a7e617f28b1001101a33a"
FIRECRACKER_TAG="v1.18.0"
FIRECRACKER_CONFIG_SHA256_X86_64="153ca1b40f3312bfb40b7587b471ea548a915f98f480f0d0892a1537957a2147"
FIRECRACKER_CONFIG_SHA256_AARCH64="5c73202d00b5591ad987d9f808208a318e317fd32dbc17de613c5a93fabe2939"
DOCKER_BUILD_IMAGE="${DOCKER_BUILD_IMAGE:-debian:13}"

OUTPUT="./vmlinux-${KERNEL_VERSION}"
ARCH="x86_64"
JOBS="$(nproc 2>/dev/null || echo 4)"
WORK_DIR=""
BUILD_MODE="auto" # auto | docker | local

usage() {
  sed -n '2,26p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

die() {
  echo "error: $*" >&2
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -o|--output)
      [[ $# -ge 2 ]] || die "--output requires a value"
      OUTPUT="$2"
      shift 2
      ;;
    -a|--arch)
      [[ $# -ge 2 ]] || die "--arch requires a value"
      ARCH="$2"
      shift 2
      ;;
    -j|--jobs)
      [[ $# -ge 2 ]] || die "--jobs requires a value"
      JOBS="$2"
      shift 2
      ;;
    -w|--work-dir)
      [[ $# -ge 2 ]] || die "--work-dir requires a value"
      WORK_DIR="$2"
      shift 2
      ;;
    --docker)
      BUILD_MODE="docker"
      shift
      ;;
    --local)
      BUILD_MODE="local"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "unknown argument: $1 (pass --help for usage)"
      ;;
  esac
done

case "${ARCH}" in
  x86_64|amd64)
    ARCH="x86_64"
    FC_CONFIG_ARCH="x86_64"
    BASE_CONFIG_SHA256="${FIRECRACKER_CONFIG_SHA256_X86_64}"
    KERNEL_MAKE_ARCH="x86_64"
    KERNEL_TARGET="vmlinux"
    KERNEL_ARTIFACT="vmlinux"
    DOCKER_PLATFORM="linux/amd64"
    ;;
  arm64|aarch64)
    ARCH="arm64"
    FC_CONFIG_ARCH="aarch64"
    BASE_CONFIG_SHA256="${FIRECRACKER_CONFIG_SHA256_AARCH64}"
    KERNEL_MAKE_ARCH="arm64"
    KERNEL_TARGET="Image"
    KERNEL_ARTIFACT="arch/arm64/boot/Image"
    DOCKER_PLATFORM="linux/arm64"
    ;;
  *)
    die "unsupported --arch '${ARCH}' (expected x86_64 or arm64)"
    ;;
esac

if ! [[ "${JOBS}" =~ ^[0-9]+$ ]] || (( JOBS < 1 )); then
  die "--jobs must be a positive integer (got '${JOBS}')"
fi

# Required built-in (=y) kernel flags verified via `scripts/config --state`.
REQUIRED_Y_FLAGS=(
  # LFCS Storage / LVM / XFS / Swap / Loop / MD RAID1
  CONFIG_MD
  CONFIG_BLK_DEV_MD
  CONFIG_MD_RAID1
  CONFIG_BLK_DEV_DM
  CONFIG_DM_SNAPSHOT
  CONFIG_DM_THIN_PROVISIONING
  CONFIG_XFS_FS
  CONFIG_XFS_POSIX_ACL
  CONFIG_SWAP
  CONFIG_BLK_DEV_LOOP
  # Airgapped k3s + zero-TAP dummy0 + containerd overlayfs + flannel
  CONFIG_DUMMY
  CONFIG_PACKET
  CONFIG_OVERLAY_FS
  CONFIG_VETH
  CONFIG_BRIDGE
  CONFIG_BRIDGE_NETFILTER
  CONFIG_VXLAN
  # Netfilter xtables (kube-proxy / kube-router / iptables / ufw)
  CONFIG_NETFILTER_NETLINK_LOG
  CONFIG_NF_CT_NETLINK
  CONFIG_NETFILTER_XT_MATCH_COMMENT
  CONFIG_NETFILTER_XT_MATCH_STATISTIC
  CONFIG_NETFILTER_XT_MATCH_MARK
  CONFIG_NETFILTER_XT_MATCH_STATE
  CONFIG_NETFILTER_XT_MATCH_CONNTRACK
  CONFIG_NETFILTER_XT_MATCH_HL
  CONFIG_NETFILTER_XT_MATCH_LIMIT
  CONFIG_NETFILTER_XT_MATCH_MULTIPORT
  CONFIG_NETFILTER_XT_MATCH_PHYSDEV
  CONFIG_NETFILTER_XT_MATCH_RECENT
  CONFIG_NETFILTER_XT_TARGET_LOG
  CONFIG_NETFILTER_XT_TARGET_MARK
  CONFIG_NETFILTER_XT_TARGET_NFLOG
  CONFIG_IP6_NF_MATCH_HL
  CONFIG_IP6_NF_MATCH_RT
  # ipset (kube-router NetworkPolicy enforcement)
  CONFIG_IP_SET
  CONFIG_IP_SET_HASH_IP
  CONFIG_IP_SET_HASH_NET
  CONFIG_IP_SET_HASH_IPPORT
  CONFIG_IP_SET_HASH_IPPORTIP
  CONFIG_IP_SET_HASH_IPPORTNET
  CONFIG_IP_SET_HASH_NETPORT
  CONFIG_IP_SET_LIST_SET
  CONFIG_NETFILTER_XT_SET
  # nf_tables (iptables-nft + ufw + nftables + modern NetworkPolicy/kube-proxy)
  CONFIG_NF_TABLES
  CONFIG_NF_TABLES_INET
  CONFIG_NF_TABLES_IPV4
  CONFIG_NF_TABLES_IPV6
  CONFIG_NFT_CT
  CONFIG_NFT_LIMIT
  CONFIG_NFT_LOG
  CONFIG_NFT_MASQ
  CONFIG_NFT_REDIR
  CONFIG_NFT_REJECT
  CONFIG_NFT_REJECT_INET
  CONFIG_NFT_REJECT_IPV4
  CONFIG_NFT_REJECT_IPV6
  CONFIG_NFT_NUMGEN
  CONFIG_NFT_HASH
  CONFIG_NFT_NAT
  CONFIG_NFT_COMPAT
)

has_local_build_deps() {
  local host_arch
  host_arch="$(uname -m)"
  if [[ "${ARCH}" == "x86_64" && "${host_arch}" != "x86_64" ]]; then
    return 1
  fi
  if [[ "${ARCH}" == "arm64" && "${host_arch}" != "aarch64" && "${host_arch}" != "arm64" ]]; then
    return 1
  fi
  for bin in gcc make flex bison bc curl tar xz; do
    command -v "${bin}" >/dev/null 2>&1 || return 1
  done
  # Verify libelf and openssl headers are present (required by objtool/certs).
  if ! printf '#include <gelf.h>\n#include <openssl/opensslv.h>\nint main(void){return 0;}\n' \
      | gcc -x c - -o /dev/null -lelf >/dev/null 2>&1; then
    return 1
  fi
  return 0
}

if [[ "${BUILD_MODE}" == "auto" ]]; then
  if has_local_build_deps; then
    BUILD_MODE="local"
  elif command -v docker >/dev/null 2>&1; then
    BUILD_MODE="docker"
  else
    die "missing local kernel build dependencies (gcc, make, flex, bison, bc, libelf-dev, libssl-dev) and 'docker' is unavailable"
  fi
fi

# Re-invoke inside an ephemeral Docker container when BUILD_MODE=docker.
if [[ "${BUILD_MODE}" == "docker" && "${EASYSHELL_KERNEL_IN_DOCKER:-0}" != "1" ]]; then
  command -v docker >/dev/null 2>&1 || die "--docker requested but 'docker' is not installed"
  OUT_ABS="$(mkdir -p "$(dirname "${OUTPUT}")" && cd "$(dirname "${OUTPUT}")" && pwd)/$(basename "${OUTPUT}")"
  OUT_DIR_ABS="$(dirname "${OUT_ABS}")"
  OUT_BASE="$(basename "${OUT_ABS}")"
  SCRIPT_ABS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

  DOCKER_ARGS=(
    --rm
    --platform "${DOCKER_PLATFORM}"
    -e EASYSHELL_KERNEL_IN_DOCKER=1
    -v "${SCRIPT_ABS}:/build-firecracker-kernel.sh:ro"
    -v "${OUT_DIR_ABS}:/out"
  )

  CONTAINER_WORK_ARG=()
  if [[ -n "${WORK_DIR}" ]]; then
    mkdir -p "${WORK_DIR}"
    WORK_ABS="$(cd "${WORK_DIR}" && pwd)"
    DOCKER_ARGS+=(-v "${WORK_ABS}:/work")
    CONTAINER_WORK_ARG=(--work-dir /work)
  fi

  echo "Compiling Linux ${KERNEL_VERSION} (${ARCH}) inside ephemeral Docker container (${DOCKER_BUILD_IMAGE}, -j${JOBS})..."
  exec docker run "${DOCKER_ARGS[@]}" "${DOCKER_BUILD_IMAGE}" bash -euo pipefail -c '
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
      build-essential flex bison bc libelf-dev libssl-dev cpio kmod xz-utils curl ca-certificates python3 >/dev/null
    exec bash /build-firecracker-kernel.sh --local --arch "$1" --jobs "$2" --output "/out/$3" "${@:4}"
  ' -- "${ARCH}" "${JOBS}" "${OUT_BASE}" "${CONTAINER_WORK_ARG[@]}"
fi

# Local build execution path.
CLEANUP_WORK_DIR=0
if [[ -z "${WORK_DIR}" ]]; then
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/easyshell-kernel-build.XXXXXX")"
  CLEANUP_WORK_DIR=1
else
  mkdir -p "${WORK_DIR}"
fi

OUT_DIR="$(dirname "${OUTPUT}")"
mkdir -p "${OUT_DIR}"
TMP_OUT="${OUT_DIR}/.$(basename "${OUTPUT}").tmp.$$"

cleanup() {
  rm -f "${TMP_OUT}"
  if [[ "${CLEANUP_WORK_DIR}" == "1" ]]; then
    rm -rf "${WORK_DIR}"
  fi
}
trap cleanup EXIT

TARBALL="${WORK_DIR}/linux-${KERNEL_VERSION}.tar.xz"
KERNEL_URL="https://cdn.kernel.org/pub/linux/kernel/v6.x/linux-${KERNEL_VERSION}.tar.xz"
BASE_CONFIG="${WORK_DIR}/microvm-kernel-ci-${FC_CONFIG_ARCH}-6.1.config"
BASE_CONFIG_URL="https://raw.githubusercontent.com/firecracker-microvm/firecracker/${FIRECRACKER_TAG}/resources/guest_configs/microvm-kernel-ci-${FC_CONFIG_ARCH}-6.1.config"
SRC_DIR="${WORK_DIR}/linux-${KERNEL_VERSION}"

if [[ ! -s "${TARBALL}" ]]; then
  echo "Fetching Linux ${KERNEL_VERSION} source tarball..."
  curl -fsSL --retry 3 "${KERNEL_URL}" -o "${TARBALL}.part"
  mv -f "${TARBALL}.part" "${TARBALL}"
fi
echo "Verifying SHA-256 checksum for ${TARBALL}..."
printf '%s  %s\n' "${KERNEL_TARBALL_SHA256}" "${TARBALL}" | sha256sum -c -

if [[ ! -s "${BASE_CONFIG}" ]]; then
  echo "Fetching Firecracker ${FIRECRACKER_TAG} 6.1 microVM base config (${FC_CONFIG_ARCH})..."
  curl -fsSL --retry 3 "${BASE_CONFIG_URL}" -o "${BASE_CONFIG}.part"
  mv -f "${BASE_CONFIG}.part" "${BASE_CONFIG}"
fi
echo "Verifying SHA-256 checksum for ${BASE_CONFIG}..."
printf '%s  %s\n' "${BASE_CONFIG_SHA256}" "${BASE_CONFIG}" | sha256sum -c -

if [[ ! -d "${SRC_DIR}/scripts" ]]; then
  echo "Extracting Linux ${KERNEL_VERSION}..."
  tar -xf "${TARBALL}" -C "${WORK_DIR}"
fi

cd "${SRC_DIR}"
cp "${BASE_CONFIG}" .config

echo "Applying EasyShell LFCS Storage + Airgapped k3s/NetworkPolicy config fragment..."
for flag in "${REQUIRED_Y_FLAGS[@]}"; do
  ./scripts/config --enable "${flag}"
done

# Resolve dependencies non-interactively using default answers for newly exposed symbols.
make ARCH="${KERNEL_MAKE_ARCH}" olddefconfig >/dev/null

# Verify EVERY required config flag resolved to built-in (=y).
echo "Verifying ${#REQUIRED_Y_FLAGS[@]} required kernel config flags via scripts/config --state..."
MISSING_FLAGS=()
for flag in "${REQUIRED_Y_FLAGS[@]}"; do
  state="$(./scripts/config --state "${flag}")"
  if [[ "${state}" != "y" ]]; then
    MISSING_FLAGS+=("${flag}=${state}")
  fi
done

if (( ${#MISSING_FLAGS[@]} > 0 )); then
  die "kernel config verification failed; expected '=y' for: ${MISSING_FLAGS[*]}"
fi
echo "All ${#REQUIRED_Y_FLAGS[@]} required kernel config flags verified (=y)."

# Compile reproducibly.
export KBUILD_BUILD_TIMESTAMP="Thu Jan 01 00:00:00 UTC 2026"
export KBUILD_BUILD_USER="easyshell"
export KBUILD_BUILD_HOST="reproducible"
export KBUILD_BUILD_VERSION="1"

echo "Compiling ${KERNEL_TARGET} with -j${JOBS}..."
make ARCH="${KERNEL_MAKE_ARCH}" LOCALVERSION="-easyshell" -j"${JOBS}" "${KERNEL_TARGET}"

[[ -s "${KERNEL_ARTIFACT}" ]] || die "expected compiled kernel artifact not found: ${KERNEL_ARTIFACT}"

cp "${KERNEL_ARTIFACT}" "${TMP_OUT}"
chmod 0444 "${TMP_OUT}"
mv -f "${TMP_OUT}" "${OUTPUT}"

SHA256="$(sha256sum "${OUTPUT}" | awk '{print $1}')"
SIZE_BYTES="$(stat -c '%s' "${OUTPUT}")"
SIZE_MIB="$(awk -v b="${SIZE_BYTES}" 'BEGIN { printf "%.2f", b / (1024 * 1024) }')"

echo "================================================================================"
echo "Built Firecracker kernel : ${OUTPUT}"
echo "Linux version            : ${KERNEL_VERSION}-easyshell (${ARCH})"
echo "Firecracker base config  : ${FIRECRACKER_TAG} microvm-kernel-ci-${FC_CONFIG_ARCH}-6.1.config"
echo "Binary size              : ${SIZE_BYTES} bytes (${SIZE_MIB} MiB)"
echo "SHA-256                  : ${SHA256}"
echo "================================================================================"
