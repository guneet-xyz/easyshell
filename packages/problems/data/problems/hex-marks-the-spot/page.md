# Problem Statement

Captain Shellbeard is back. Yes, the one with the twelve-levels-deep JSON treasure map. After you summed up all his gold, he decided his secrets needed better protection, so he fired his cartographer, bought a laptop, and saved his new map as **hexadecimal**.

"No landlubber can read hex!", he roars, tapping `/home/map.hex` with his hook. Every byte of the directions was turned into two hex digits: `A` became `41`, a space became `20`, and a line break became `0a` (or `0A`). The Captain then printed it all out, wrapped it in oilcloth, and buried the _decoder_ separately. Classic Shellbeard.

You don't need the decoder. You have a shell.

Decode the map in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. `/home/map.hex` contains plain hexadecimal digits (two digits per byte, mixed uppercase and lowercase, wrapped across lines of at most 60 digits, with no addresses or `0x` prefixes).
2. Line breaks wrapping `map.hex` are not part of the message; actual line breaks _inside_ the directions are encoded as `0a`/`0A`.
3. Convert the hex back into text (preserving all line breaks and UTF-8 emoji) and save the decoded directions to `/home/map.txt` (i.e. `map.txt` in `/home`).
4. Leave `/home/map.hex` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, read the decoded treasure map:

- `cat /home/map.txt`
