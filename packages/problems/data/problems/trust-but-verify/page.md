# Problem Statement

Your boss wants **shellfish 2.0** installed on every machine in the office by lunch. Naturally, the official download server picked this exact morning to go down, so you grabbed everything from the first mirror that showed up in the search results: `totally-legit-mirror.biz`. The site had three "DOWNLOAD NOW" buttons, a countdown timer, and a dancing hot dog. Very professional.

Before you install anything (remember what happened last time the intern ran `curl ... | sh`?), you check. Luckily, the shellfish project publishes a `SHA256SUMS` file inside `/home/downloads/`: a SHA-256 fingerprint for every file in the release. Change a single byte of a file and its fingerprint changes completely.

Verify the checksums in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Everything is inside `/home/downloads/`, including `/home/downloads/SHA256SUMS`.
2. Each line of `SHA256SUMS` has a SHA-256 checksum, two spaces, and a filename relative to `downloads/`.
3. Verify every file listed in `SHA256SUMS`, collect the filenames whose checksum does **not** match, strip any `: FAILED` suffix, sort them alphabetically (`sort`), and save them (one per line) to `/home/tampered.txt` (i.e. `tampered.txt` in `/home`).
4. **Ignore unlisted files** in `/home/downloads/` that do not appear in `SHA256SUMS` (such as `free-ram.exe` and `claim-your-prize.txt`).
5. Watch out for valid files whose _filename_ contains the word `FAILED` (like `FAILED-experiments.txt`): judge each file strictly by its checksum result (`: FAILED` at the end of the line), not by its name!
6. Leave all files inside `/home/downloads/` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your report:

- `cat /home/tampered.txt`
