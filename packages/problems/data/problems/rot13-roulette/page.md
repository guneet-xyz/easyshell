# Problem Statement

Your friend Max is throwing a party, and you're invited! Probably. The invitation arrived in `/home/invitation.txt`, and it reads like someone sneezed on a keyboard:

```
SVANY HCQNGR (i3.2, V cebzvfr):
```

Max has encrypted it with **ROT13**, a cipher so legendary that it was already a joke in the 1980s. Every letter is swapped with the letter 13 places further along the alphabet (`A` ↔ `N`, `B` ↔ `O`, …, `M` ↔ `Z`). Since the alphabet has 26 letters, doing it twice gets you right back where you started, which Max considers "double the security".

Max has also hinted, very loudly, that anyone who can't decode it "isn't technical enough for this party". Show Max what technical looks like.

Decode the invitation in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Decode the ROT13 message in `/home/invitation.txt` and save the result to `/home/decoded.txt` (i.e. `decoded.txt` in `/home`).
2. Rotate **both** uppercase and lowercase letters by 13 places, preserving their case (`A` → `N`, `n` → `a`).
3. Leave everything else completely untouched: digits (`221B`, `21:30`, `N0tR0t13`), spaces, punctuation, and line breaks must stay exactly as they are.
4. Leave `/home/invitation.txt` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, read the decoded party invitation:

- `cat /home/decoded.txt`
