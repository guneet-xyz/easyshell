# Problem Statement

Your contact at the embassy is extremely dramatic. They wear sunglasses indoors, refer to the office printer as "the asset", and once sent you a voice note that was just heavy breathing followed by "you know what to do".

Today `/home/message.txt` arrived. Every line is written backwards, **and** the lines are in reverse order, so the last line of the file is actually the first line of the message. "For security," they said. You suspect it's mostly for the drama.

You are not going to read it in a mirror while standing on your head. You have a shell.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Decode `/home/message.txt` and save the result to `/home/decoded.txt` (i.e. `decoded.txt` in `/home`):
   - reverse the order of the lines (the last line becomes the first), and
   - reverse the characters within each line.
2. Blank lines stay blank; they just move along with everything else.
3. Leave `/home/message.txt` untouched.

# Example

If `/home/message.txt` contains:

```
.noon ta teeM
,tnegA
```

then `/home/decoded.txt` should contain:

```
Agent,
Meet at noon.
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/decoded.txt`
- `wc -l /home/message.txt /home/decoded.txt`
