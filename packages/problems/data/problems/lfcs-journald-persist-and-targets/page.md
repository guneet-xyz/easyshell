# Problem Statement

Currently `systemd-journald` is configured for volatile in-memory storage (via `/etc/systemd/journald.conf.d/easyshell.conf`), meaning logs are lost on reboot. In addition, an operations service `/etc/systemd/system/app-worker.service` expects a custom systemd target **`app-stack.target`** that does not yet exist.

Enable persistent journald storage with disk and retention limits, flush runtime logs to `/var/log/journal`, and create and activate **`app-stack.target`** with `app-worker.service` wired into it. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Configure persistent `systemd-journald` drop-in**:
   - Create `/etc/systemd/journald.conf.d/persistent.conf` (sorts after `easyshell.conf` so it overrides `Storage=volatile`):
     - `Storage=persistent`
     - `SystemMaxUse=128M`
     - `MaxRetentionSec=7day`
2. **Initialize `/var/log/journal` and flush live logs**:
   - Create `/var/log/journal`, restart `systemd-journald` (`systemctl restart systemd-journald`), and run `journalctl --flush`.
   - Confirm `/var/log/journal/$(cat /etc/machine-id)/` contains live `.journal` files.
3. **Create custom target `/etc/systemd/system/app-stack.target`**:
   - Configure `[Unit]` with:
     - `Requires=multi-user.target`
     - `After=multi-user.target`
     - `AllowIsolate=yes`
4. **Wire `app-worker.service` and activate `app-stack.target`**:
   - Reload systemd (`systemctl daemon-reload`), enable `app-worker.service` (`systemctl enable app-worker.service` so `app-stack.target.wants/app-worker.service` is created), and start `app-stack.target` (`systemctl start app-stack.target`).

# Verification Checklist

Before evaluating, verify persistent journal storage and your custom target:

- `ls -la /var/log/journal/$(cat /etc/machine-id)/`
- `journalctl --disk-usage`
- `systemctl status app-stack.target app-worker.service --no-pager`
- `systemctl list-dependencies app-stack.target --no-pager`
