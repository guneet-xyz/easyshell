# Problem Statement

A newly provisioned Ubuntu server ships with a permissive OpenSSH daemon configuration in `/etc/ssh/sshd_config` (`PermitRootLogin yes`, `PasswordAuthentication yes`, `PubkeyAuthentication no`, `MaxAuthTries 6`, and default port `22`).

Your job is to harden the OpenSSH server configuration so it enforces key-based access for `deployops` on port `2222`, and confirm that both syntax validation (`sshd -t`) and effective configuration inspection (`sshd -T`) match policy. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Configure hardened OpenSSH directives** (using `/etc/ssh/sshd_config.d/99-hardening.conf` or editing `/etc/ssh/sshd_config` directly):
   - `Port 2222` (do not leave port `22` active)
   - `PermitRootLogin no`
   - `PasswordAuthentication no`
   - `PubkeyAuthentication yes`
   - `AllowUsers deployops`
   - `MaxAuthTries 3`
2. **Validate syntax and effective policy**:
   - Confirm `sshd -t` exits `0` with no errors.
   - Confirm `sshd -T` reports all six effective directives accurately.

# Verification Checklist

Before evaluating, verify your setup interactively:

- `sshd -t`
- `sshd -T | grep -E '^(port|permitrootlogin|passwordauthentication|pubkeyauthentication|allowusers|maxauthtries) '`
