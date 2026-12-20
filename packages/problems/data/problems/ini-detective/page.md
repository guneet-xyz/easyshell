# Problem Statement

Extract the `port` value from the `[database]` section of `config.ini`.

# Requirements

- Read `config.ini` in the current directory and print only the value of the single uncommented `port` key inside the exact `[database]` section.
- Ignore lines before the first section header and ignore other sections (such as `[database_replica]` or `[database-old]`).
- Skip comment lines starting with `;` (e.g., `;port = 1234`).
- Match only the exact key `port` (not `port_admin` or `replica_port`), ignoring optional whitespace around `=`.

# Example

Input (`config.ini`):

```ini
[server]
port = 4000

[database]
host = db.internal
port = 5432
```

Output:

```
5432
```
