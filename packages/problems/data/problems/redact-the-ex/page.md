# Problem Statement

Your best friend Sam is getting married in an hour, and you're the best man. You've rehearsed the speech in `/home/speech.txt` in the mirror. You've rehearsed it in the shower. You've rehearsed it for the Uber driver, who gave it four stars.

Then you read it one last time and realise it mentions Kevin, Sam's ex, **fourteen times**. You don't know how this happened. Kevin is also, somehow, on `/home/seating-chart.txt` at Table 6—and catering already printed the place cards, so do **not** touch the seating chart!

There's no time to rewrite the speech. There is, however, time for one quick command.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. In `/home/speech.txt`, replace **every** occurrence of the text `Kevin` with `[REDACTED]`.
2. That includes every `Kevin` on a line that mentions him more than once, and every `Kevin` that's part of a longer word: `Kevin's` becomes `[REDACTED]'s`, `#TeamKevin` becomes `#Team[REDACTED]`, `Kevinators` becomes `[REDACTED]ators`, and `KevinCon` becomes `[REDACTED]Con`.
3. `Kevin` is always spelled with exactly that capitalisation.
4. Edit `/home/speech.txt` **in place**: leave everything apart from the Kevins exactly as it was, and do not leave any temporary or extra files behind in `/home`.
5. Leave `/home/seating-chart.txt` completely untouched.

# Example

This line:

```
Kevin and Sam did everything together. Kevin's mum still sends Sam a Christmas card.
```

becomes:

```
[REDACTED] and Sam did everything together. [REDACTED]'s mum still sends Sam a Christmas card.
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home`:

- `grep Kevin /home/speech.txt` (should return nothing)
- `cat /home/speech.txt`
- `ls -la /home` (only `speech.txt` and untouched `seating-chart.txt`)
