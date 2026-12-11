# Problem Statement

An internal host has broken local name resolution: `/etc/nsswitch.conf` queries `dns` before local `files`, `/etc/hosts` is missing required internal service mappings, and a stale `/etc/hosts` entry points `api.internal` to an obsolete IP address (`198.51.100.99`).

Your job is to repair `/etc/hosts` and `/etc/nsswitch.conf` so internal hostnames resolve reliably through the local hosts database. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Update `/etc/hosts`**:
   - Keep the existing `127.0.0.1 localhost` mapping intact.
   - Map `10.20.30.10` to `db.internal` and alias `db`.
   - Map `10.20.30.20` to `cache.internal` and alias `cache`.
   - Remove the stale `198.51.100.99` entry for `api.internal` and map `api.internal` to `127.0.0.1`.
   - _Note_: In containers, `/etc/hosts` is bind-mounted—edit it in place (e.g., via `nano`, `cat tmp > /etc/hosts`, or `cp tmp /etc/hosts`) rather than `sed -i` or `mv`.
2. **Repair `/etc/nsswitch.conf`**:
   - Update the `hosts:` database line so `files` appears before `dns` (for example: `hosts: files dns`).
3. **Verify resolution**:
   - Confirm `getent hosts db.internal` (and `db`) resolves to `10.20.30.10`.
   - Confirm `getent hosts cache.internal` (and `cache`) resolves to `10.20.30.20`.
   - Confirm `getent hosts api.internal` resolves to `127.0.0.1`.

# Verification Checklist

Before evaluating, verify your setup interactively:

- `grep '^hosts:' /etc/nsswitch.conf`
- `cat /etc/hosts`
- `getent hosts db.internal db cache.internal cache api.internal`
