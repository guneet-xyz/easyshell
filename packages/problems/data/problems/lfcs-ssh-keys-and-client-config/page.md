# Problem Statement

The `deployops` service account needs an automated SSH identity and client alias to connect to `prod-web` (`10.50.0.12` on port `2222`) without interactive prompts.

Your job is to generate a passphrase-less `ed25519` SSH keypair for `deployops`, authorize the public key for incoming SSH authentication, enforce strict SSH permissions and ownership, and create an SSH client config entry for `prod-web`. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/home/deployops/.ssh`**:
   - Owned by `deployops:deployops` with permissions `0700`.
2. **Generate an `ed25519` SSH keypair (passphrase-less)**:
   - Private key at `/home/deployops/.ssh/id_ed25519` (mode `0600`, owned `deployops:deployops`).
   - Public key at `/home/deployops/.ssh/id_ed25519.pub` (mode `0644`, owned `deployops:deployops`).
3. **Authorize the public key**:
   - Add the generated public key to `/home/deployops/.ssh/authorized_keys` (mode `0600`, owned `deployops:deployops`).
4. **Configure SSH client alias**:
   - Create `/home/deployops/.ssh/config` (mode `0600`, owned `deployops:deployops`) with a `Host prod-web` block setting:
     - `HostName 10.50.0.12`
     - `User deployops`
     - `Port 2222`
     - `IdentityFile ~/.ssh/id_ed25519`

# Verification Checklist

Before evaluating, verify your setup interactively:

- `ls -la /home/deployops/.ssh`
- `ssh-keygen -l -f /home/deployops/.ssh/id_ed25519.pub`
- `su - deployops -c 'ssh -G prod-web | grep -E "^(hostname|user|port|identityfile) "'`
