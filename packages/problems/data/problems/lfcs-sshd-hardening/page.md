# Problem Statement

The default OpenSSH server configuration in **`/etc/ssh/sshd_config`** is overly permissive. Harden the SSH daemon configuration to enforce key-based authentication exclusively for **`deployops`** on port **`2222`**.

# Requirements

- Configure OpenSSH (via **`/etc/ssh/sshd_config.d/99-hardening.conf`** or **`/etc/ssh/sshd_config`**) so configuration syntax is valid and effective settings enforce all six policies:
  - `Port 2222` (port `22` must not remain active)
  - `PermitRootLogin no`
  - `PasswordAuthentication no`
  - `PubkeyAuthentication yes`
  - `AllowUsers deployops`
  - `MaxAuthTries 3`
