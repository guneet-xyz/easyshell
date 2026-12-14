# Problem Statement

You've just finished the launch announcement in `/home/announcement.txt` for the latest feature of your Twitter clone. It's clear, it's friendly, and it has emojis. You're proud of it.

Marketing has reviewed it and has one note: "It doesn't feel EXCITING enough." Their solution, as always, is caps lock. Unfortunately the caps lock key on the marketing laptop broke last quarter from overuse, so the job lands on your desk.

You could retype the whole thing with your pinky glued to Shift. Or you could let the shell do the shouting while you sip your coffee in dignified silence.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Convert every lowercase ASCII letter (`a` to `z`) in `/home/announcement.txt` to uppercase and save the result to `/home/shouted.txt` (i.e. `shouted.txt` in `/home`).
2. Everything else stays exactly as it is: letters that are already uppercase, digits, punctuation, spaces, blank lines, and emoji.
3. Leave `/home/announcement.txt` untouched.

# Example

If `/home/announcement.txt` contains:

```
Big news: we're on version 2.0! 🎉
```

then `/home/shouted.txt` should contain:

```
BIG NEWS: WE'RE ON VERSION 2.0! 🎉
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/shouted.txt`
- `wc -l /home/announcement.txt /home/shouted.txt`
