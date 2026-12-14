# Problem Statement

The backup worked. Your boss was happy for almost four whole minutes.

Then, during the all-hands meeting, he plugged his laptop into the projector and opened his `/home/downloads/` folder in front of the entire company. Four years of tax returns, cat memes, the Zoom installer (twice), a file called `untitled (3)`, `archive.tar.gz`, uppercase `.JPG`/`.PDF`/`.TXT` files, and something called `.secret-plans.txt` that nobody is allowed to mention. HR is "looking into it".

Your boss has decided this is your problem now. He read somewhere that professionals sort their files by extension, so that's what you're doing, before the next all-hands. He'll be watching. On the projector.

Organize `/home/downloads/` in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Sort every regular file that sits **directly** inside `/home/downloads/`. Files that are already inside a subdirectory of `downloads/` (like `downloads/pdf/2022-invoice.pdf` and `downloads/photos/beach.jpg`) stay exactly where they are, and so does `/home/todo.txt`.
2. Move each of those files, keeping its exact name and contents, into `/home/downloads/<ext>/`, where `<ext>` is the file's extension: the text after the **last** dot in its name. `archive.tar.gz` goes to `downloads/gz/` and `report.v1.0.pdf` goes to `downloads/pdf/`.
3. Extensions are **case-sensitive**: `IMG_0001.JPG` goes to `downloads/JPG/` while `IMG_0002.jpg` goes to `downloads/jpg/`.
4. Files without an extension (no dot in the name, like `LICENSE`, `Makefile`, or `untitled (3)`) go to `downloads/misc/`.
5. Hidden files (names starting with `.`) are sorted too, but their leading dot doesn't count as an extension separator: `.DS_Store` has no extension and goes to `downloads/misc/`, while `.secret-plans.txt` goes to `downloads/txt/`.
6. Create any folders you need. If a folder already exists (like `downloads/pdf/`), move matching files into it alongside whatever is already there.

# Example

Before:

```
downloads/
├── cat.jpg
├── taxes.2023.pdf
├── untitled (3)
└── pdf/
    └── old-invoice.pdf
```

After:

```
downloads/
├── jpg/
│   └── cat.jpg
├── misc/
│   └── untitled (3)
└── pdf/
    ├── old-invoice.pdf
    └── taxes.2023.pdf
```

# Constraints

- No file name ends with a dot.
- No file in `downloads/` has the same name as a folder you need to create (there's no file called `misc` or `pdf`, for example).

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your organized folder:

- `find /home/downloads -maxdepth 1 -type f` (should print nothing)
- `find /home/downloads -type f | sort`
