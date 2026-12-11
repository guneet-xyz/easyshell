# Problem Statement

Your engineering team wants every newly provisioned Linux user to start with a standardized home directory layout: a welcome `README.txt`, a private `projects` directory, and a consistent `ll` shell alias. Rather than configuring each account manually after creation, customize `/etc/skel` first and then provision `dev1` and `dev2` so both inherit the template automatically.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Add `/etc/skel/README.txt`**:
   - Create `/etc/skel/README.txt` containing the exact single line:
     ```text
     Welcome to the engineering server.
     ```
2. **Add `/etc/skel/projects`**:
   - Create directory `/etc/skel/projects` with permissions `0750`.
3. **Configure the `ll` alias in `/etc/skel/.bashrc`**:
   - Ensure `/etc/skel/.bashrc` sets `alias ll='ls -la'` (note that Ubuntu's default `/etc/skel/.bashrc` defines `alias ll='ls -alF'`; appending `alias ll='ls -la'` to the end of `/etc/skel/.bashrc` or replacing that line ensures `ll` resolves to `ls -la`).
4. **Provision users `dev1` and `dev2`**:
   - Create local users `dev1` and `dev2` with `/bin/bash` as their login shell and home directories (`/home/dev1` and `/home/dev2`) populated from `/etc/skel`.
   - Ensure both users inherit `README.txt`, `projects` (with mode `0750`), and `.bashrc` (with `alias ll='ls -la'`), all owned by their respective user and primary group (`dev1:dev1` and `dev2:dev2`).

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat /etc/skel/README.txt && stat -c '%a' /etc/skel/projects`
- `grep -E "^[[:space:]]*alias[[:space:]]+ll=" /etc/skel/.bashrc`
- `stat -c '%U:%G %a %n' /home/dev1/README.txt /home/dev1/projects /home/dev1/.bashrc`
- `stat -c '%U:%G %a %n' /home/dev2/README.txt /home/dev2/projects /home/dev2/.bashrc`
