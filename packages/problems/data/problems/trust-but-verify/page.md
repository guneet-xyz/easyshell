# Problem Statement

Verify the SHA-256 checksums listed in `downloads/SHA256SUMS` and report any files whose contents do not match.

# Requirements

- Inspect `downloads/SHA256SUMS`, where each line has `<64-hex-sha256>  <filename>` (two spaces separating the hash from a filename relative to `downloads/`). All listed files exist; ignore unlisted files in `downloads/`.
- Verify each listed file's SHA-256 digest (filenames contain no spaces or colons, but may contain the word `FAILED`).
- Print only the filenames that fail verification (no extra status text), one per line, sorted in ASCII order.
- If every listed file matches its expected checksum, print `ALL CLEAR`.
