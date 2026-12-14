# Problem Statement

It's 2 a.m. and your Twitter clone can't connect to its database. The logs say `connection refused`, which is the database's way of saying "you have the wrong port, genius".

The port is in `/home/config.ini`. So is every other port. Every team that ever touched the app added their own section, and every single one of them picked a `port`: `[server]`, `[cache]`, `[metrics]`, the "temporary" `[database_replica]` from 2022, `[database-old]`... Somewhere in there is the one that matters.

```ini
; Chirp config. DO NOT TOUCH. - Steve

[server]
host = 0.0.0.0
port = 4000

[database]
host = db.internal
port = 5432
```

You put on your detective hat. It's a very nice hat.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Read the config file at `/home/config.ini`.
2. Find the value of the `port` key in the `[database]` section and save that port number (and nothing else) to `/home/db-port.txt` (i.e. `db-port.txt` in `/home`).
3. A section starts at a line like `[database]` and runs until the next section header (or the end of the file). The section name must match **exact**: `[database_replica]` and `[database-old]` are different sections. Lines before the first section header don't belong to any section.
4. Keys and values are written as `key = value`. There may be any number of spaces around the `=` (including none), and they are not part of the key or value.
5. The key must be **exact** `port`: keys like `port_admin`, `db_port_legacy`, or `replica_port` don't count.
6. Lines starting with `;` are comments (even if they look like `; port = 1234` or `;port=4321`). Ignore them.
7. Leave `/home/config.ini` untouched.

# Example

For the `config.ini` above, `/home/db-port.txt` should contain:

```
5432
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/db-port.txt`
