# Problem Statement

Provision a passphrase-less **`ed25519`** SSH keypair, `authorized_keys` entry, and client alias **`prod-web`** for service account **`deployops`** with strict OpenSSH ownership and permissions.

# Requirements

- Create **`/home/deployops/.ssh`** owned by **`deployops:deployops`** with mode **`0700`**.
- Generate a passphrase-less **`ed25519`** keypair owned by **`deployops:deployops`**:
  - Private key **`/home/deployops/.ssh/id_ed25519`** (mode **`0600`**)
  - Public key **`/home/deployops/.ssh/id_ed25519.pub`** (mode **`0644`**)
- Authorize the generated public key in **`/home/deployops/.ssh/authorized_keys`** (owned **`deployops:deployops`**, mode **`0600`**).
- Create **`/home/deployops/.ssh/config`** (owned **`deployops:deployops`**, mode **`0600`**) defining **`Host prod-web`** with:
  - `HostName 10.50.0.12`
  - `User deployops`
  - `Port 2222`
  - `IdentityFile ~/.ssh/id_ed25519`
