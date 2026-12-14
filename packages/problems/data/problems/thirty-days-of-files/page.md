# Problem Statement

Remember your diary? The one you started in the terminal, with that heartfelt entry about redirection? That was also the last entry. Your diary has been silent ever since.

But it's a new month, and you're a new you. This month you're going to journal **every single day**. To prove your commitment, you'll create a journal file for every day of the month right now, before you lose your nerve. Each one will say `TODO`. For now. They'll get filled in. Probably. Definitely. Look, the important thing is that the files exist.

Notice there's already an old `/home/journal/day-01.txt` lying around from an earlier burst of optimism—overwrite it cleanly. A fresh start is a fresh start.

Generate the journal files inside your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Read the number of days in this month from `/home/days.txt` (do not hardcode `30`—check what `/home/days.txt` contains!).
2. Ensure `/home/journal` exists (`mkdir -p /home/journal`).
3. Inside `/home/journal/`, create one file for each day from `1` up to the number in `/home/days.txt`, named `day-NN.txt`, where `NN` is zero-padded to two digits: `day-01.txt`, `day-02.txt`, …, `day-09.txt`, `day-10.txt`, …
4. Each file must contain exact text `Day N: TODO` followed by a trailing newline, where `N` is the day number **without** leading zero padding (`Day 7: TODO`, not `Day 07: TODO`).
5. Overwrite any pre-existing journal file (such as `/home/journal/day-01.txt`).
6. Do not create extra files, and leave `/home/days.txt` and `/home/diary.txt` untouched.

# Example

For days 1, 2, and 10:

| File                 | Contents       |
| -------------------- | -------------- |
| `journal/day-01.txt` | `Day 1: TODO`  |
| `journal/day-02.txt` | `Day 2: TODO`  |
| `journal/day-10.txt` | `Day 10: TODO` |

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home/journal` right in the terminal:

- `ls /home/journal | wc -l`
- `cat /home/journal/day-01.txt /home/journal/day-09.txt /home/journal/day-28.txt`
