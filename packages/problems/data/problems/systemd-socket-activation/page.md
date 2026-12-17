# Problem Statement

A lightweight health daemon has been installed at `/usr/local/bin/echo-healthd`. Instead of binding its own TCP port at boot, the daemon expects **systemd socket activation**: it refuses to start unless PID 1 `systemd` hands it a pre-bound listening file descriptor (`LISTEN_FDS=1`, file descriptor `3`).

Configure on-demand socket activation so `systemd` owns `127.0.0.1:9300` via a `.socket` unit and spawns `echo-healthd.service` automatically only when the first client connects. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/systemd/system/echo-healthd.socket`**:
   - `[Unit]` with a non-empty `Description=`.
   - `[Socket]` with:
     - `ListenStream=127.0.0.1:9300`
     - `Accept=no`
   - `[Install]` with `WantedBy=sockets.target`.
2. **Create `/etc/systemd/system/echo-healthd.service`**:
   - `[Unit]` with a non-empty `Description=` and `Requires=echo-healthd.socket` (and `After=echo-healthd.socket`).
   - `[Service]` with `ExecStart=/usr/local/bin/echo-healthd` (setting `NonBlocking=true` is recommended).
3. **Validate, reload, and enable only the `.socket` unit**:
   - Confirm `systemd-analyze verify /etc/systemd/system/echo-healthd.socket /etc/systemd/system/echo-healthd.service` passes cleanly.
   - Run `systemctl daemon-reload`.
   - Enable and start **only** `echo-healthd.socket` (`systemctl enable --now echo-healthd.socket`). Do **not** enable `echo-healthd.service` for boot.
4. **Verify on-demand activation**:
   - Confirm `echo-healthd.socket` is listening on `127.0.0.1:9300`.
   - Send a request to `http://127.0.0.1:9300/health` and confirm it returns HTTP `200` JSON with `"socket_activated": true` and automatically transitions `echo-healthd.service` to `active`.

# Verification Checklist

Before evaluating, you can test true on-demand activation yourself:

- `systemd-analyze verify /etc/systemd/system/echo-healthd.socket /etc/systemd/system/echo-healthd.service`
- `systemctl is-enabled echo-healthd.socket` (must be `enabled`)
- `systemctl stop echo-healthd.service && systemctl is-active echo-healthd.service` (should be `inactive`)
- `curl -fsS http://127.0.0.1:9300/health | jq .`
- `systemctl is-active echo-healthd.service` (should now be `active`)
