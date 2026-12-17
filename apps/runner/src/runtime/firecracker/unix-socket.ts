// ==========================================
// Safe Linux Unix-domain socket opener using `O_PATH | O_NOFOLLOW` +
// `/proc/self/fd/${fd}`.
//
// Benefits:
//   1. Bypasses Linux's 108-byte `sockaddr_un.sun_path` limit (e.g. deep
//      Firecracker jailer chroot paths like `/srv/easyshell/vm-pool/chroot/
//      firecracker/easyshell-<uuid>/root/fc.sock`).
//   2. Prevents symlink-swap TOCTOU redirection attacks (`O_NOFOLLOW` +
//      `fstat().isSocket()`).
// ==========================================

import fs from "node:fs"

// Linux O_PATH (not exported by node:fs); identical on x86_64 and arm64.
const O_PATH = 0o10000000

export interface OpenedUnixSocket {
  readonly connectPath: string
  close(): void
}

/**
 * Opens a Unix domain socket path without following symlinks and returns a
 * short `/proc/self/fd/<fd>` connect path plus an idempotent `close()` handle.
 */
export function openUnixSocketNoFollow(socketPath: string): OpenedUnixSocket {
  const fd = fs.openSync(socketPath, O_PATH | fs.constants.O_NOFOLLOW)

  let isSocket = false
  try {
    isSocket = fs.fstatSync(fd).isSocket()
  } catch (err: unknown) {
    try {
      fs.closeSync(fd)
    } catch {
      // Ignore close error during failed stat cleanup.
    }
    throw err
  }

  if (!isSocket) {
    try {
      fs.closeSync(fd)
    } catch {
      // Ignore close error.
    }
    const err = new Error(
      `Path "${socketPath}" is not a Unix domain socket`,
    ) as NodeJS.ErrnoException
    err.code = "ENOTSOCK"
    throw err
  }

  let closed = false
  return {
    connectPath: `/proc/self/fd/${fd}`,
    close(): void {
      if (closed) return
      closed = true
      try {
        fs.closeSync(fd)
      } catch {
        // Ignore already-closed fd errors.
      }
    },
  }
}
