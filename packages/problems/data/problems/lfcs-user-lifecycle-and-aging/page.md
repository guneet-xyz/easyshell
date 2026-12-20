# Problem Statement

Provision a fixed-term contractor account **`carol`** in a local **`developers`** group with strict identity attributes, password aging rules, and a scheduled account expiration date.

# Requirements

- Create local group **`developers`**.
- Create local user **`carol`** with:
  - UID **`2100`** and GECOS comment **`Carol Engineer`**
  - Login shell **`/bin/bash`** and home directory **`/home/carol`** owned by **`carol`**
  - **`developers`** as a **supplementary** group (keep **`carol`** as primary group, not `developers`)
- Configure password aging for **`carol`**: minimum **`7`** days, maximum **`90`** days, and warning period **`14`** days.
- Set **`carol`**'s account expiration date to **`2030-12-31`**.
