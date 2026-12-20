# Problem Statement

Extract every crew member's name from the colon-separated file `manifest.txt`, skipping comment lines.

# Requirements

- Read `manifest.txt`, where data lines have four colon-separated fields: `name:rank:home_planet:shoe_size`.
- Skip lines that **start** with `#`; keep lines that contain `#` elsewhere (e.g., `Unit #7`).
- Print the first field (`name`) of each remaining line in file order, one per line, preserving spaces within names.

# Example

Input (`manifest.txt`):

```
# manifest
Alice:captain:Earth:42
Unit #7:navigator:Mars:10
```

Output:

```
Alice
Unit #7
```
