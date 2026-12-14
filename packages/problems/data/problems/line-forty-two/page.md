# Problem Statement

After seven and a half million years of computation, the supercomputer Deep Thought has finally finished. The pan-dimensional mice who built it have gathered around the printer, holding their breath.

Deep Thought, being a computer, didn't just print the answer. It printed its entire work log into `/home/guide.txt`: every coffee break, every recount, every existential crisis. The answer is in there somewhere. On line 42. Obviously.

The mice don't have another seven and a half million years to scroll. Help them out.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Extract **only** line 42 of `/home/guide.txt` (the first line of the file is line 1) and save it to `/home/answer.txt` (i.e. `answer.txt` in `/home`).
2. Preserve line 42 verbatim, including any spaces at the start or in the middle of the line.
3. Leave `/home/guide.txt` untouched.

> **Note:** Deep Thought loves to pad its log with lines that _sound_ like the answer. Trust the line number, not the vibes.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat -A /home/answer.txt`
- `wc -l /home/answer.txt`
