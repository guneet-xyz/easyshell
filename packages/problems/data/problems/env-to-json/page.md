# Problem Statement

The intern has discovered a shiny new deploy tool. It is fast, it is beautiful, it has a logo shaped like a rocket, and it only accepts configuration as **JSON**.

Your Twitter clone's configuration lives in `/home/.env`. It has dozens of variables, written over the years by people who have since moved on to "new challenges". You are not typing all of that out by hand, and you are definitely not letting the intern do it (the intern's last "quick config tweak" took the site down for six hours, and the intern's laptop is still on fire).

```sh
# Chirp production config
APP_NAME=Chirp
PORT=4000

DATABASE_URL=postgres://melon:hunter2@db.internal:5432/chirp?sslmode=require
EDIT_BUTTON_ENABLED=false
```

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. The config is in `/home/.env` (yes, it's a hidden file: `ls -a` will show it).
2. Skip empty lines and comment lines that start with `#`. A `#` anywhere else is just part of the value.
3. Every other line looks like `KEY=value`. Keys never contain `=`, but values can: split each line at the **first** `=` only.
4. Keep the value verbatim—everything after that first `=`, exactly as written: don't strip quotes or spaces (`MOTTO="move fast"` becomes `"\"move fast\""`, and leading spaces stay). An empty value (`EMPTY=`) becomes an empty string `""`.
5. Every value must be a JSON string, even if it looks like a number (`"4000"`) or a boolean (`"false"`).
6. Save the resulting single JSON object to `/home/config.json` (i.e. `config.json` in `/home`), and leave `/home/.env` untouched.

# Example

For the `.env` above, `/home/config.json` should contain:

```json
{
  "APP_NAME": "Chirp",
  "PORT": "4000",
  "DATABASE_URL": "postgres://melon:hunter2@db.internal:5432/chirp?sslmode=require",
  "EDIT_BUTTON_ENABLED": "false"
}
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/config.json`
- `jq -e 'type == "object" and length == 25' /home/config.json`
