# Problem Statement

Standardize the new-user skeleton in **`/etc/skel`** and provision users **`dev1`** and **`dev2`** so both automatically inherit the updated home directory template.

# Requirements

- Create **`/etc/skel/README.txt`** containing the exact single line: `Welcome to the engineering server.`
- Create directory **`/etc/skel/projects`** with mode **`0750`**.
- Update **`/etc/skel/.bashrc`** so its effective `ll` alias is **`alias ll='ls -la'`** (overriding Ubuntu's default `ls -alF` definition).
- Create local users **`dev1`** and **`dev2`** with login shell **`/bin/bash`** and home directories **`/home/dev1`** and **`/home/dev2`** populated from `/etc/skel`, each inheriting `README.txt`, `projects` (`0750`), and `.bashrc` (`alias ll='ls -la'`) owned by `dev1:dev1` and `dev2:dev2`.
