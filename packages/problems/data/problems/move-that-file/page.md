# Problem Statement

Files don't always belong where they start. Your task is to **move a single file** (`/home/payload.json`) into a destination directory (`/home/datadir/`), keeping its filename and contents intact while leaving everything else untouched.

Complete the move inside your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Create the directory `/home/datadir/` (i.e. `datadir/` in your home directory) if it does not already exist.
2. Move `/home/payload.json` into `/home/datadir/` so it lives at `/home/datadir/payload.json`.
3. Keep the filename (`payload.json`) and its contents unchanged, and ensure `/home/payload.json` no longer exists at its old location.
4. Leave all other files and folders (`/home/notes.txt`, `/home/archive/other_payload.json`) untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, verify your filesystem:

- `ls -la /home /home/datadir`
