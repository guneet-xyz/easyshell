# Problem Statement

A new contractor engineer, `carol`, is joining your team on a fixed-term engagement. You need to provision the local `developers` group, create her Linux account with specific identity attributes, enforce password aging rules, and configure an automatic account expiration date so access ends on schedule.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create the `developers` group**: Create a local group named `developers`.
2. **Create user `carol` with exact account attributes**:
   - **UID**: `2100`
   - **Comment (GECOS)**: `Carol Engineer`
   - **Login shell**: `/bin/bash`
   - **Home directory**: `/home/carol` (must exist and be owned by `carol`)
   - **Supplementary group**: Add `carol` to `developers` as a **supplementary** group (keep her default primary group `carol`, not `developers`).
3. **Configure password aging for `carol`**:
   - Minimum days between password changes: `7`
   - Maximum password validity: `90` days
   - Warning period before password expires: `14` days
4. **Configure account expiration for `carol`**:
   - Set the account expiration date to **`2030-12-31`**.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `getent group developers`
- `getent passwd carol`
- `id carol`
- `stat -c '%U:%G %a' /home/carol`
- `chage -l carol`
