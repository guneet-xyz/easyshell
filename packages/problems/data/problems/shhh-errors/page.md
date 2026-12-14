# Problem Statement

You've found `/home/fortune-teller.sh`, a script run by the mysterious Madame Shellena. Her fortunes are genuinely excellent. The problem is that Madame Shellena also complains. Constantly. About the dust on her crystal ball, about Mercury being in retrograde, about her missing tarot cards.

Luckily, Madame Shellena is a professional. She says her fortunes on **standard output** (file descriptor `1`) and does all her complaining on **standard error** (file descriptor `2`). In your terminal both streams land on the same screen, so it all looks like one big rant—but they are two separate streams, and you can send each one somewhere different.

Keep the fortunes. Silence the drama. Then click **Evaluate Environment** to grade your work.

# Instructions

1. Run `/home/fortune-teller.sh` (i.e. `./fortune-teller.sh` from `/home`).
2. Save everything it prints on **standard output**—unchanged and in the exact same order—into `/home/fortunes.txt` (i.e. `fortunes.txt` in `/home`).
3. Discard **standard error** by redirecting file descriptor `2` to `/dev/null` (`2>/dev/null`).
4. Leave `/home/fortune-teller.sh` completely untouched.

> **Note:** Don't try to filter the complaints by their text with `grep -v`. Some of Madame Shellena's real fortunes mention `WARNING` or `ERROR`, and some of her complaints on stderr look just like fortunes. The only reliable difference is the stream they're printed on.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your captured fortunes:

- `cat /home/fortunes.txt`
- `wc -l /home/fortunes.txt`
