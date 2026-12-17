#!/usr/bin/env bash
# ==============================================================================
# Build the shared hypervisor-enforced read-only Firecracker `agent.ext4` disk.
#
# When attached as `/dev/vdb` (`is_read_only: true`) and mounted inside a
# `linux-systemd` microVM at `/.easyshell-ro`, the disk provides:
#   /.easyshell-ro/entrypoint   (0555, static Go binary from apps/entrypoint)
#   /.easyshell-ro/busybox      (0555, static busybox.static verifier shell)
#
# Usage:
#   scripts/build-vm-agent-disk.sh [options]
#
# Options:
#   -o, --output <path>       Destination ext4 image path (default: ./agent.ext4)
#   -a, --arch <amd64|arm64>  Target Linux architecture (default: amd64)
#   -s, --size-mb <N>         Sparse ext4 size in MiB (default: 16, min: 8)
#       --entrypoint <path>   Use an existing static entrypoint binary
#       --busybox <path>      Use an existing static busybox binary
#   -h, --help                Show this help message
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

OUTPUT="./agent.ext4"
ARCH="amd64"
SIZE_MB=16
ENTRYPOINT_BIN=""
BUSYBOX_BIN=""
ALPINE_IMAGE="${ALPINE_IMAGE:-alpine:3.21}"

usage() {
  sed -n '2,22p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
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
    -s|--size-mb)
      [[ $# -ge 2 ]] || die "--size-mb requires a value"
      SIZE_MB="$2"
      shift 2
      ;;
    --entrypoint)
      [[ $# -ge 2 ]] || die "--entrypoint requires a value"
      ENTRYPOINT_BIN="$2"
      shift 2
      ;;
    --busybox)
      [[ $# -ge 2 ]] || die "--busybox requires a value"
      BUSYBOX_BIN="$2"
      shift 2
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
  amd64) APK_ARCH="x86_64" ;;
  arm64) APK_ARCH="aarch64" ;;
  *) die "unsupported --arch '${ARCH}' (expected amd64 or arm64)" ;;
esac

if ! [[ "${SIZE_MB}" =~ ^[0-9]+$ ]] || (( SIZE_MB < 8 )); then
  die "--size-mb must be an integer >= 8 (got '${SIZE_MB}')"
fi

command -v mkfs.ext4 >/dev/null 2>&1 || die "mkfs.ext4 (e2fsprogs) is required"

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/easyshell-agent-disk.XXXXXX")"
trap 'rm -rf "${TMP_DIR}"' EXIT

STAGE_DIR="${TMP_DIR}/stage"
mkdir -p "${STAGE_DIR}"
chmod 0755 "${STAGE_DIR}"

# 1. Obtain static entrypoint binary
if [[ -n "${ENTRYPOINT_BIN}" ]]; then
  [[ -f "${ENTRYPOINT_BIN}" ]] || die "entrypoint binary not found: ${ENTRYPOINT_BIN}"
  cp "${ENTRYPOINT_BIN}" "${STAGE_DIR}/entrypoint"
else
  ENTRYPOINT_SRC="${REPO_ROOT}/apps/entrypoint"
  [[ -f "${ENTRYPOINT_SRC}/go.mod" ]] || die "apps/entrypoint not found under ${REPO_ROOT}"

  if command -v go >/dev/null 2>&1; then
    echo "Building static linux/${ARCH} entrypoint with local Go..."
    (
      cd "${ENTRYPOINT_SRC}"
      CGO_ENABLED=0 GOOS=linux GOARCH="${ARCH}" \
        go build -trimpath -ldflags="-s -w" -o "${STAGE_DIR}/entrypoint" .
    )
  elif command -v docker >/dev/null 2>&1; then
    echo "Building static linux/${ARCH} entrypoint via Docker (${ALPINE_IMAGE})..."
    docker run --rm \
      -v "${ENTRYPOINT_SRC}:/src/entrypoint:ro" \
      -v "${STAGE_DIR}:/out" \
      "${ALPINE_IMAGE}" \
      sh -eu -c "apk add --no-cache go >/dev/null && cd /src/entrypoint && CGO_ENABLED=0 GOOS=linux GOARCH=${ARCH} go build -trimpath -ldflags='-s -w' -o /out/entrypoint ."
  else
    die "either 'go' or 'docker' is required to build apps/entrypoint (or pass --entrypoint <path>)"
  fi
fi

# 2. Obtain static busybox binary (works natively AND cross-arch without QEMU!)
if [[ -n "${BUSYBOX_BIN}" ]]; then
  [[ -f "${BUSYBOX_BIN}" ]] || die "busybox binary not found: ${BUSYBOX_BIN}"
  cp "${BUSYBOX_BIN}" "${STAGE_DIR}/busybox"
else
  command -v docker >/dev/null 2>&1 || die "'docker' is required to extract static busybox from ${ALPINE_IMAGE} (or pass --busybox <path>)"
  case "$(uname -m)" in
    x86_64|amd64) HOST_DOCKER_ARCH="amd64" ;;
    aarch64|arm64) HOST_DOCKER_ARCH="arm64" ;;
    *) HOST_DOCKER_ARCH="${ARCH}" ;;
  esac
  echo "Extracting static linux/${ARCH} (Alpine ${APK_ARCH}) busybox via native linux/${HOST_DOCKER_ARCH} ${ALPINE_IMAGE}..."
  docker run --rm \
    --platform "linux/${HOST_DOCKER_ARCH}" \
    -v "${STAGE_DIR}:/out" \
    "${ALPINE_IMAGE}" \
    sh -eu -c "apk add --no-cache alpine-keys >/dev/null && apk fetch --no-cache --arch ${APK_ARCH} --keys-dir /usr/share/apk/keys/${APK_ARCH} -o /tmp busybox-static >/dev/null && tar -xzf /tmp/busybox-static-*.apk -C /tmp bin/busybox.static && cp /tmp/bin/busybox.static /out/busybox"
fi

# 3. Verify binaries are non-empty and set read/execute-only permissions
for bin in entrypoint busybox; do
  target="${STAGE_DIR}/${bin}"
  [[ -s "${target}" ]] || die "staged ${bin} binary is empty"
  chmod 0555 "${target}"
  if command -v file >/dev/null 2>&1; then
    file_desc="$(file -b "${target}")"
    if [[ "${file_desc}" != *"ELF"* ]]; then
      die "staged ${bin} is not an ELF executable: ${file_desc}"
    fi
    if [[ "${file_desc}" != *"statically linked"* && "${file_desc}" != *"static-pie linked"* ]]; then
      die "staged ${bin} must be statically linked: ${file_desc}"
    fi
  fi
done

# 4. Build sparse ext4 disk image atomically
OUT_DIR="$(dirname "${OUTPUT}")"
mkdir -p "${OUT_DIR}"
TMP_IMG="${OUT_DIR}/.$(basename "${OUTPUT}").tmp.$$"
trap 'rm -rf "${TMP_DIR}" "${TMP_IMG}"' EXIT

truncate -s "${SIZE_MB}M" "${TMP_IMG}"
mkfs.ext4 -F -q -d "${STAGE_DIR}" -L "easyshell-agent" "${TMP_IMG}"
chmod 0444 "${TMP_IMG}"
mv -f "${TMP_IMG}" "${OUTPUT}"

echo "Built read-only Firecracker agent disk: ${OUTPUT} (${SIZE_MB} MiB sparse ext4, linux/${ARCH})"
ls -lh "${OUTPUT}"
