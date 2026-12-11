# Problem Statement

Operations tools have been installed under `/opt/ops-tools/bin` (including the `ops-check` utility), and every user logging into this host needs consistent environment variables and `PATH` configuration.

Configure persistent system-wide shell profile settings in `/etc/profile.d/ops-env.sh` and PAM environment defaults in `/etc/environment`. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/profile.d/ops-env.sh`**:
   - Owned by `root:root` with mode `0644` so all users can read and source it during login.
   - Add `/opt/ops-tools/bin` to `PATH` while preserving the existing `$PATH` entries, and export `PATH`.
   - Export `OPS_ENV=production`.
   - Export `EDITOR=/usr/bin/vim`.
2. **Update `/etc/environment`**:
   - Add `APP_REGION=us-east-1` to `/etc/environment` (using plain `KEY=VALUE` PAM syntax—do **not** use `export` in `/etc/environment`).
   - Preserve existing entries in `/etc/environment` (such as `PATH=...`).
3. **Verify in a fresh login shell**:
   - Confirm that a fresh login shell (`bash -lc`) resolves `ops-check` in `PATH`, executes `ops-check`, and exports `OPS_ENV=production` and `EDITOR=/usr/bin/vim`.
   - Confirm that a fresh PAM login (`su - opsuser`) also receives `APP_REGION=us-east-1`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `ls -l /etc/profile.d/ops-env.sh /etc/environment`
- `bash -lc 'command -v ops-check && ops-check && printf "OPS_ENV=%s EDITOR=%s\n" "$OPS_ENV" "$EDITOR"'`
- `su - opsuser -c 'printf "APP_REGION=%s OPS_ENV=%s EDITOR=%s\n" "$APP_REGION" "$OPS_ENV" "$EDITOR" && ops-check'`
