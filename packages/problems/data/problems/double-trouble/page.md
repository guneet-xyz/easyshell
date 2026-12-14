# Problem Statement

Melon Usk posted a frog meme on your Twitter clone, and it was _so good_ that you saved it. Then you saved it again, in case the first one got lost. Then once more as `frog-final.jpg`. Then as `Copy of frog.jpg`, for reasons lost to history.

Fast forward a year: `/home/memes/` is a swamp. The frog has taken over, the doge has cloned itself, and the stonks are going up only in the sense that there are more and more of them. Every duplicate copy is byte-for-byte identical to the original. Free your disk from the frog army.

(Before you ask: yes, these "JPEGs" are ASCII art. The budget for this problem didn't stretch to real JPEGs.)

Deduplicate `/home/memes/` in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Inspect the files in `/home/memes/` (i.e. `memes/` from `/home`). Files with **byte-for-byte identical content** form a group of duplicates.
2. In each duplicate group, **keep only the file whose name sorts first** and delete all other copies.
3. "Sorts first" means standard byte order (`LC_ALL=C`, the way `sort` and `ls` order names in this terminal): a space comes before `-` and `.`, `-` comes before `.`, and uppercase letters come before lowercase ones. For example, `Copy of frog.jpg` sorts before `Frog.jpg` and `frog.jpg`, `cat-copy.jpg` sorts before `cat.jpg`, and `stonks (1).jpg` sorts before `stonks.jpg`.
4. Leave files with unique content untouched, even if their names look similar or they differ by only a single byte (such as a missing trailing newline).
5. Handle filenames containing spaces and parentheses safely.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home/memes/`:

- `ls -la /home/memes`
- `md5sum /home/memes/* | sort`
