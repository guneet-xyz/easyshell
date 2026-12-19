# Guest VM Agent (`-mode vm-agent`) — Wire Protocol Specification

> Canonical wire protocol between the EasyShell Runner (`FirecrackerBackend`) on the host and `/entrypoint -mode vm-agent` running inside a Firecracker KVM microVM (`linux-systemd` runtime).
>
> Implementation: `apps/entrypoint/vmagent/`

---

## 1. Overview & Transport

The guest VM agent runs inside each Firecracker microVM as a static, zero-CGo Go binary (`/entrypoint -mode vm-agent`) listening on a Linux `AF_VSOCK` stream socket (default port `10789`, `VMADDR_CID_ANY`).

For deterministic CI tests and local non-VM debugging, the agent also accepts Unix domain sockets via `-vm-agent-listen unix:///path/to/vm-agent.sock`.

### Concurrency Model: One Connection per RPC Stream

Every RPC (`health`, `pty`, `exec`, `verify`, `snapshot`) opens a **dedicated stream connection** and closes it when the RPC completes.

- **Zero head-of-line blocking:** A long-lived interactive `pty` stream never delays concurrent `health`, `exec`, `verify`, or `snapshot` calls.
- **Simple cancellation:** Closing a `pty` connection immediately signals client disconnect and triggers process-group / session teardown (`SIGTERM` → grace → `SIGKILL`) and child reaping.

### Firecracker Host `v.sock` Handshake

Firecracker exposes guest `AF_VSOCK` listeners on the host as a Unix domain socket (`v.sock`, configured via the Firecracker `/vsock` API).

Before sending the first binary frame from the host, the host client **must** perform Firecracker's ASCII line handshake on the newly dialed `v.sock` Unix socket:

1. Host connects to the microVM's Unix socket (`v.sock`).
2. Host writes:
   ```text
   CONNECT 10789\n
   ```
3. Firecracker replies with a single newline-terminated line:
   ```text
   OK <host_port>\n
   ```
   (On failure—for example, if the guest agent is not yet listening—Firecracker closes the socket or returns an error line instead of `OK `.)
4. Immediately after the `\n` of `OK <host_port>\n`, the socket switches to raw pass-through to the guest's `AF_VSOCK` port `10789`, and both sides speak the binary framed protocol below.

> **Note:** When connecting directly to `-vm-agent-listen unix:///path/to/sock` in unit/integration tests (without Firecracker), skip the `CONNECT` / `OK` handshake and begin sending binary frames immediately.

---

## 2. Binary Framing

All messages after transport setup are length-prefixed binary frames:

```text
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|   type (1B)   |              length (4B, uint32 BE) ...       |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|  ... length   |                payload (length bytes) ...     |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

| Field     | Offset | Size     | Encoding                | Notes                                                    |
| --------- | ------ | -------- | ----------------------- | -------------------------------------------------------- |
| `type`    | `0`    | `1` byte | `uint8`                 | Must be one of `0x01..0x08`                              |
| `length`  | `1`    | `4` byte | Big-endian `uint32`     | Payload length in bytes; strictly `<= 1048576` (`1 MiB`) |
| `payload` | `5`    | `length` | Raw bytes or UTF-8 JSON | Omitted when `length == 0`                               |

### Framing Invariants

- **Header size:** `5` bytes (`HeaderSize = 5`).
- **Maximum payload size:** `1048576` bytes (`1 MiB`, `MaxFramePayloadBytes = 1 << 20`).
- **Pre-allocation enforcement:** Both guest and host **must** validate `length <= 1048576` **before** allocating a payload buffer to prevent guest OOM / DoS from malformed headers.
- **Stream chunking:** The agent emits `STDOUT` and `STDERR` in chunks up to `32768` bytes (`32 KiB`) per frame; clients should similarly chunk `STDIN` frames (`<= 32 KiB` recommended, never exceeding `1 MiB`).
- **Zero-length `EOF`:** `EOF` (`0x07`) frames **must** carry `length == 0`; non-empty `EOF` frames are rejected as `invalid_frame`.

### Frame Types

| Hex    | Name     | Direction      | Payload Format                                                                           |
| ------ | -------- | -------------- | ---------------------------------------------------------------------------------------- |
| `0x01` | `REQ`    | Client → Agent | UTF-8 JSON request envelope (`Request`)                                                  |
| `0x02` | `RESP`   | Agent → Client | UTF-8 JSON response envelope (`Response`)                                                |
| `0x03` | `STDIN`  | Client → Agent | Raw bytes (PTY keyboard input or `exec`/`verify` stdin chunk)                            |
| `0x04` | `STDOUT` | Agent → Client | Raw bytes (PTY output or `exec`/`verify` stdout chunk)                                   |
| `0x05` | `STDERR` | Agent → Client | Raw bytes (`exec`/`verify` stderr chunk)                                                 |
| `0x06` | `RESIZE` | Client → Agent | UTF-8 JSON `{"cols": number, "rows": number}` (live PTY `TIOCSWINSZ`)                    |
| `0x07` | `EOF`    | Client → Agent | Empty (`length == 0`); closes child stdin pipe for `exec` / `verify`                     |
| `0x08` | `EXIT`   | Agent → Client | UTF-8 JSON `{"code": number, "signal"?: string, "timed_out"?: bool, "truncated"?: bool}` |

### Protocol-Level Errors

If the first frame on a connection violates framing or envelope rules, the agent replies with a single `RESP` frame (`ok: false`) and closes the connection:

| `error_code`         | Meaning                                                            |
| -------------------- | ------------------------------------------------------------------ |
| `frame_too_large`    | Incoming frame declared `length > 1048576`                         |
| `invalid_frame`      | Unknown frame type, non-empty `EOF`, or first frame was not `REQ`  |
| `invalid_request`    | Malformed JSON or missing/invalid required fields                  |
| `unknown_op`         | Unrecognized `req.op`                                              |
| `spawn_failed`       | Failed to allocate PTY, create pipes, or start child process       |
| `invalid_path`       | `snapshot` path is relative, contains `..`, or contains a NUL byte |
| `snapshot_too_large` | `snapshot` raw bytes, JSON map, or `RESP` frame exceeded 1 MiB cap |
| `snapshot_failed`    | Unexpected I/O error while reading `/home`                         |

---

## 3. RPC Operations

Every RPC begins with `Client → Agent: REQ` followed by `Agent → Client: RESP`.

- **Unary RPCs** (`health`, `snapshot`): complete immediately after `RESP` and close the connection.
- **Streaming RPCs** (`pty`, `exec`, `verify`): return `RESP {"ok": true, "pid": <int>}` upon process start (or `RESP {"ok": false, ...}` on error), exchange stream frames, and terminate with `EXIT` followed by connection close.

---

### 3.1 `health` (Unary)

Probes agent liveness and optional guest `systemd` readiness.

#### Frame Sequence

```text
Client -> Agent: REQ  {"op":"health"}
Agent  -> Client: RESP {"ok":true,"agent_version":"0.1.0","pid":42,"uptime_ms":1250,"systemd_state":"running","ready":true}
```

#### Response Fields

| Field           | Type      | Description                                                                                                                   |
| --------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `ok`            | `boolean` | Always `true` on success                                                                                                      |
| `agent_version` | `string`  | Agent binary version string                                                                                                   |
| `pid`           | `number`  | Guest PID of the `vm-agent` process                                                                                           |
| `uptime_ms`     | `number`  | Milliseconds since `vm-agent` started                                                                                         |
| `systemd_state` | `string?` | Output of `systemctl is-system-running` when booted with PID 1 `systemd` (`/run/systemd/system` exists); omitted otherwise    |
| `ready`         | `boolean` | `true` when systemd is absent OR `systemd_state` is `"running"` / `"degraded"`; `false` while `"starting"` / `"initializing"` |

---

### 3.2 `pty` (Streaming)

Allocates a real Linux PTY, spawns a login shell (`argv[0] = "-" + basename(shell)`), streams raw terminal I/O, and applies live `TIOCSWINSZ` resizes.

#### Frame Sequence

```text
Client -> Agent: REQ    {"op":"pty","shell":"/bin/bash","cols":120,"rows":40,"cwd":"/home","term":"xterm-256color"}
Agent  -> Client: RESP   {"ok":true,"pid":108}
Client -> Agent: STDIN  <raw keyboard bytes>           (0..N)
Client -> Agent: RESIZE {"cols":140,"rows":45}         (0..N)
Agent  -> Client: STDOUT <raw PTY output bytes>        (0..N)
Agent  -> Client: EXIT   {"code":0}
```

#### Request Fields

| Field   | Type       | Default                 | Notes                                                          |
| ------- | ---------- | ----------------------- | -------------------------------------------------------------- |
| `op`    | `"pty"`    | _(required)_            |                                                                |
| `shell` | `string`   | `/bin/bash` → `/bin/sh` | Shell executable path; spawned as a login shell                |
| `cols`  | `number`   | `80`                    | Clamped to `[1, 500]`                                          |
| `rows`  | `number`   | `24`                    | Clamped to `[1, 200]`                                          |
| `cwd`   | `string`   | `/home` (if dir)        | Initial working directory                                      |
| `term`  | `string`   | `"xterm-256color"`      | Sets `TERM` environment variable                               |
| `uid`   | `number?`  | agent uid               | Optional target UID (chowns PTY slave when agent runs as root) |
| `gid`   | `number?`  | agent gid               | Optional target GID                                            |
| `env`   | `string[]` | `[]`                    | Additional `KEY=VALUE` overrides appended after defaults       |

#### Disconnect & Reaping Behavior

The shell runs as a new session leader (`Setsid: true`, `Setctty: true`, `sid == pgid == pid`). If the host closes the connection or the agent receives `SIGTERM`/`SIGINT`, the agent sends `SIGTERM` to the entire PTY session (foreground pgrp via `TIOCGPGRP`, leader `-sid`, and any job-control descendants in `/proc` sharing `sid`), waits `500ms`, escalates to `SIGKILL`, closes `/dev/ptmx`, and waits on the child so zero zombies or orphaned jobs remain.

---

### 3.3 `exec` (Streaming)

Executes a bounded command in its own process group (`Setpgid: true`) with optional streamed stdin, separate stdout/stderr streams, timeout enforcement, and combined output cap enforcement.

#### Frame Sequence

```text
Client -> Agent: REQ    {"op":"exec","command":"/bin/sh","args":["-s"],"cwd":"/home","timeout_ms":30000,"max_output_bytes":1048576}
Agent  -> Client: RESP   {"ok":true,"pid":215}
Client -> Agent: STDIN  <raw bytes>                    (0..N, omitted if close_stdin=true)
Client -> Agent: EOF    <empty>                        (omitted if close_stdin=true)
Agent  -> Client: STDOUT <raw stdout bytes>            (0..N)
Agent  -> Client: STDERR <raw stderr bytes>            (0..N)
Agent  -> Client: EXIT   {"code":0,"signal":"","timed_out":false,"truncated":false}
```

#### Request Fields

| Field              | Type       | Default      | Notes                                                                                |
| ------------------ | ---------- | ------------ | ------------------------------------------------------------------------------------ |
| `op`               | `"exec"`   | _(required)_ |                                                                                      |
| `command`          | `string`   | _(required)_ | Executable path or name                                                              |
| `args`             | `string[]` | `[]`         | Argument list                                                                        |
| `cwd`              | `string`   | `/home`      | Working directory                                                                    |
| `env`              | `string[]` | `[]`         | Extra `KEY=VALUE` entries appended to agent environment                              |
| `uid`              | `number?`  | agent uid    | Optional target UID                                                                  |
| `gid`              | `number?`  | agent gid    | Optional target GID                                                                  |
| `timeout_ms`       | `number`   | `30000`      | Clamped to `<= 300000` (5 min); expiry kills `-pgid` with `SIGKILL`                  |
| `max_output_bytes` | `number`   | `1048576`    | Combined `stdout + stderr` cap (max `1 MiB`); exceeding kills `-pgid` with `SIGKILL` |
| `close_stdin`      | `boolean`  | `false`      | When `true`, attaches `/dev/null` to stdin and skips waiting for `STDIN`/`EOF`       |

#### `EXIT` Payload (`0x08`)

| Field       | Type      | Notes                                                               |
| ----------- | --------- | ------------------------------------------------------------------- |
| `code`      | `number`  | Process exit code, or `128 + signal_number` when killed by a signal |
| `signal`    | `string?` | Signal name (e.g. `"SIGKILL"`, `"SIGTERM"`) if terminated by signal |
| `timed_out` | `boolean` | `true` if `timeout_ms` elapsed and `-pgid` was killed               |
| `truncated` | `boolean` | `true` if `stdout + stderr` exceeded `max_output_bytes`             |

---

### 3.4 `verify` (Streaming)

Executes a hidden host-supplied `verify_script` strictly over stdin using the agent's preconfigured read-only trusted shell and hardened clean environment.

#### Frame Sequence

```text
Client -> Agent: REQ    {"op":"verify","cwd":"/home","timeout_ms":30000,"max_output_bytes":1048576}
Agent  -> Client: RESP   {"ok":true,"pid":309}
Client -> Agent: STDIN  <verify.sh bytes>              (1..N)
Client -> Agent: EOF    <empty>
Agent  -> Client: STDOUT <LiveVerifyResult JSON bytes> (0..N)
Agent  -> Client: STDERR <stderr bytes>                (0..N)
Agent  -> Client: EXIT   {"code":0}
```

#### Request Fields

Only `cwd`, `timeout_ms`, and `max_output_bytes` are honored. **`command`, `args`, `env`, `uid`, `gid`, and `close_stdin` in `REQ` are unconditionally ignored.**

The host concatenates `STDOUT` frames and validates the output against `LiveVerifyResultSchema` (`packages/problems/schema.ts`).

---

### 3.5 `snapshot` (Unary)

Captures regular files under `/home` (or a validated absolute `path`) into a UTF-8 JSON object map (`relative/path -> file_content`) matching `apps/entrypoint/submission` rules.

#### Frame Sequence

```text
Client -> Agent: REQ  {"op":"snapshot"}
Agent  -> Client: RESP {"ok":true,"snapshot":"{\"hello.txt\":\"world\\n\"}","file_count":1,"raw_bytes":6}
```

#### Request Fields

| Field       | Type         | Default      | Notes                                                                    |
| ----------- | ------------ | ------------ | ------------------------------------------------------------------------ |
| `op`        | `"snapshot"` | _(required)_ |                                                                          |
| `path`      | `string`     | `"/home"`    | Optional absolute path; relative paths, `..`, and NUL bytes are rejected |
| `max_bytes` | `number`     | `1048576`    | Raw & JSON cap; clamped to `<= 1048576` (`1 MiB`)                        |

#### Response Fields

| Field        | Type      | Notes                                                                         |
| ------------ | --------- | ----------------------------------------------------------------------------- |
| `ok`         | `boolean` | `true` on success; `false` with `error_code: "snapshot_too_large"` on cap hit |
| `snapshot`   | `string`  | JSON-encoded `Record<string, string>` (e.g. `"{}"` when empty or missing)     |
| `file_count` | `number`  | Number of regular files captured                                              |
| `raw_bytes`  | `number`  | Total raw file bytes read                                                     |

---

## 4. Security Invariants

1. **Stdin-only hidden verifier (zero disk writes):** `verify` pipes incoming `STDIN` frames directly into the child's OS pipe fd and closes the pipe on `EOF`. The hidden `verify_script` is never written to `/tmp`, `/home`, or any guest filesystem path.
2. **Hardened `VERIFY_EXEC_ENV` (`#601` parity):** `verify` constructs an explicit minimal `cmd.Env` slice with **zero** inheritance from `os.Environ()` or `req.Env`:
   - Set:
     - `PATH=/usr/sbin:/usr/bin:/sbin:/bin` (excludes `/usr/local/bin` and `/usr/local/sbin`)
     - `HOME=/root`
     - `TERM=xterm-256color`
     - `PYTHONNOUSERSITE=1`
     - `PYTHONSAFEPATH=1`
   - Omitted / unset (never inherited): `ENV`, `BASH_ENV`, `LD_PRELOAD`, `LD_LIBRARY_PATH`, `CDPATH`, `PYTHONPATH`, `OPENSSL_CONF`, `OPENSSL_MODULES`.
3. **Read-only trusted verifier device (`/dev/vdb`):** In Firecracker microVMs, the host attaches a read-only ext4/squashfs auxiliary block device (`/dev/vdb`, `is_read_only: true`) mounted at `/.easyshell-ro` containing the statically-linked host-owned BusyBox binary (`/.easyshell-ro/busybox`). Because `-verify-shell` defaults to `/.easyshell-ro/busybox` (`-verify-shell-args sh,-s`), the verifier shell is immutable from inside the guest and immune to `/lib` or `LD_PRELOAD` tampering.
4. **Symlink-safe, TOCTOU-resistant `snapshot`:** On Linux, `snapshot` traverses directories strictly via `open(O_DIRECTORY|O_NOFOLLOW)` and `openat(O_NOFOLLOW|O_NONBLOCK)` followed by `fstat` checking `S_IFREG`. Symlinked files, symlinked subdirectories, a symlinked `/home` root itself, FIFOs, sockets, and device nodes are silently skipped; raw file bytes, JSON map bytes, and the outer `RESP` frame are all capped at `1 MiB`.
5. **Process-group isolation, zero-zombie reaping & bounded pipe/PTY drain:** Every `exec` and `verify` child runs with `Setpgid: true` and every `pty` shell runs with `Setsid: true, Setctty: true`. Timeouts, output-cap overflows, client disconnects, and agent shutdown kill the process group / PTY session (and still-attached descendants) and wait on the child before returning. Post-exit draining of stdout/stderr pipes and `/dev/ptmx` is strictly bounded (default `100ms` grace, then force-closing read ends) so `setsid` descendants keeping inherited descriptors open cannot hang RPCs or graceful shutdown.
6. **Host-only `AF_VSOCK` peer authentication (`VMADDR_CID_HOST == 2`):** The Linux `AF_VSOCK` listener verifies that every accepted peer `SockaddrVM` has `CID == VMADDR_CID_HOST` (`2`) before wrapping or dispatching the connection, and `Server.handleConn` enforces the same invariant as defense-in-depth. Guest-local loopback connections (`VMADDR_CID_LOCAL == 1`), guest self-CIDs, `VMADDR_CID_ANY`, and non-VM peer addresses are immediately closed and ignored so unprivileged guest processes cannot reach the root-privileged `vm-agent`.

---

## 5. CLI Flags & Guest Service Example

```sh
/entrypoint \
  -mode vm-agent \
  -vm-agent-listen vsock://:10789 \
  -verify-shell /.easyshell-ro/busybox \
  -verify-shell-args sh,-s
```

| Flag                 | Default                  | Description                                         |
| -------------------- | ------------------------ | --------------------------------------------------- |
| `-mode`              | `unset`                  | Set to `vm-agent`                                   |
| `-vm-agent-listen`   | `vsock://:10789`         | `vsock://[cid]:<port>` or `unix:///path/to/sock`    |
| `-verify-shell`      | `/.easyshell-ro/busybox` | Trusted shell binary invoked by the `verify` RPC    |
| `-verify-shell-args` | `sh,-s`                  | Comma-separated arguments passed to `-verify-shell` |

Example `systemd` unit baked into `linux-systemd` rootfs images (`easyshell-base-systemd`):

```ini
[Unit]
Description=EasyShell Guest VM Agent
After=local-fs.target

[Service]
Type=simple
ExecStartPre=/bin/sh -c 'mkdir -p /.easyshell-ro && (mountpoint -q /.easyshell-ro || mount -t ext4 -o ro,noload,noatime,nosuid,nodev /dev/vdb /.easyshell-ro)'
ExecStart=/.easyshell-ro/entrypoint -mode vm-agent -vm-agent-listen vsock://:10789 -verify-shell /.easyshell-ro/busybox -verify-shell-args sh,-s
Restart=always
RestartSec=1
KillMode=process

[Install]
WantedBy=multi-user.target
```

---

## 6. Building the Read-Only `agent.ext4` Disk

The host runner attaches a shared, hypervisor-enforced read-only ext4 disk (`agent.ext4`) as `/dev/vdb` (`is_read_only: true`). Build it repeatably with `scripts/build-vm-agent-disk.sh`:

```sh
scripts/build-vm-agent-disk.sh \
  --output /var/lib/easyshell-runner/firecracker/agent.ext4 \
  --arch amd64 \
  --size-mb 16
```

The script compiles a static (`CGO_ENABLED=0`) `apps/entrypoint` binary, extracts Alpine's static `busybox.static`, verifies both are statically linked ELF executables (`0555`), and writes a sparse `ext4` image labeled `easyshell-agent` containing `/entrypoint` and `/busybox` at its root (`/.easyshell-ro/entrypoint` and `/.easyshell-ro/busybox` inside the guest). Pass `--entrypoint <path>` or `--busybox <path>` to reuse prebuilt binaries.
