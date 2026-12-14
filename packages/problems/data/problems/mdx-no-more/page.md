# Problem Statement

You've got a bunch of `.mdx` files scattered across `/home` and its subdirectories, but your website plugin is throwing a tantrum because it can't deal with the MDX format. The good news? You don't even use the MDX features anyway! Time to simplify things and rename every `.mdx` file to `.md` in one swoop—watch out for nested folders, multi-dot names (`networking.commands.mdx`), filenames with spaces (`mdx-docs/migration guide.mdx`), and directories whose own name contains `mdx` (`mdx-docs/`).

Complete the rename in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Recursively find every regular file ending in `.mdx` under `/home` (at any depth).
2. Rename each one so its trailing `.mdx` extension becomes `.md`, keeping the rest of its path, filename, and contents intact (for example, `mdx-docs/migration guide.mdx` becomes `mdx-docs/migration guide.md`).
3. Do **not** rename directories (keep `mdx-docs/` as `mdx-docs/`), and leave all existing `.md`, `.txt`, `.json`, and `.html` files completely untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, verify your changes:

- `find /home -type f -name '*.mdx'`
- `find /home -type f -name '*.md' | sort`
