# Problem Statement

You've landed a job as a line cook at _Il Cesare_, a fancy restaurant run by the legendary Chef Julius. He's a genius with lettuce and deeply paranoid about his recipes, so every note he pins to the kitchen board is encrypted with a **Caesar cipher**, the one his namesake used on his generals 2,000 years ago: every letter is shifted a fixed number of places along the alphabet, wrapping around from `Z` to `A`. With a shift of 3, `A` becomes `D`, `X` becomes `A`, and `Hail` becomes `Kdlo`.

Remember Max's party invitation? ROT13 is just a Caesar cipher with a shift of 13. Chef Julius, however, picks a **secret shift** and tells no one. The sous-chef has been guessing for weeks. The sous-chef has made a lot of wrong salads.

You have one advantage: Chef Julius is a creature of habit. Every note he has ever written ends with his signature battle cry, `CROUTONS!`. There are only 25 possible shifts. That's not a cipher, that's a `for` loop.

Crack `/home/note.txt` in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. `/home/note.txt` was encrypted by shifting every letter forward by an unknown secret amount between 1 and 25. Uppercase and lowercase letters were shifted by the same amount and kept their case; digits, spaces, punctuation, and line breaks were left untouched.
2. Exactly one shift decrypts `/home/note.txt` so that its **last line ends with `CROUTONS!`**.
3. Find that shift and save the entire decrypted note to `/home/decoded.txt` (i.e. `decoded.txt` in `/home`).
4. Leave `/home/note.txt` untouched.

> **Note:** A wrong shift can still produce a line ending with `CROUTONS!` somewhere in the _middle_ of the note (Chef Julius's nephew Max brought ROT13 into the kitchen!). Check **only the last line**.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your decrypted note:

- `cat /home/decoded.txt`
- `tail -n 1 /home/decoded.txt`
