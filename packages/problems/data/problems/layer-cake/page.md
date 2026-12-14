# Problem Statement

Your spy friend is back. Yes, the dramatic one from Backwards Day, who sent you a message with every line written backwards _and_ the lines in reverse order "for security". You decoded it in about four seconds. They took it personally.

So they went to spy school (an online course, 40% off). They studied the greats: Max and his ROT13 party invitations, Captain Shellbeard and his hex treasure maps, Gerald and his base64 postcards. Then they had an idea: why use one cipher when you can use **all of them**, stacked like a seven-layer cake?

`/home/message.txt` is the result. `/home/recipe.txt` lists the 7 layers in the order they were applied, one per line: the first line is the first thing done to the original message, and the last line is the icing on top.

There are four kinds of layer:

| Layer    | What was done to the text                                                     |
| -------- | ----------------------------------------------------------------------------- |
| `base64` | encoded with `base64` (wrapped at 76 characters per line)                     |
| `rev`    | every line reversed with `rev` (the line order stays the same)                |
| `rot13`  | ROT13: letters rotated by 13 places with `tr`, everything else left untouched |
| `hex`    | encoded as plain lowercase hex with `xxd -p` (wrapped at 60 digits per line)  |

Eat the cake from the top down in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Read `/home/recipe.txt` to see all 7 layers applied to `/home/message.txt`.
2. Undo every layer in **reverse order**, starting with the **last** line of `recipe.txt` and ending with the first.
3. Save the recovered plaintext message to `/home/decoded.txt` (i.e. `decoded.txt` in `/home`).
4. Leave `/home/message.txt` and `/home/recipe.txt` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your decoded transmission:

- `cat /home/decoded.txt`
