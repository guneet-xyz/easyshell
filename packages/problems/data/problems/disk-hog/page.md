# Problem Statement

Identify which user subdirectory under `home-dirs/` consumes the most total disk space.

# Requirements

- Calculate the combined size of all files recursively inside each subdirectory of `home-dirs/`, including hidden files and files inside hidden directories.
- Account for cumulative size across all files in each directory (many small files may outweigh a single large file).
- Print only the winning directory's base name (for example, `alice`, not `home-dirs/alice/`).

# Notes

- The largest directory wins by a wide margin, so measuring exact byte totals or disk block usage produces the same winner.
