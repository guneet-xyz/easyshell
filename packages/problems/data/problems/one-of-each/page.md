# Problem Statement

You're throwing a party, and you sent the invitations through a free online form. A form with no duplicate check. Some guests RSVP'd three times "just to be sure". Grandma RSVP'd nine times, because the page kept saying "Thank you!" and she thought that was rude not to answer.

Now `/home/rsvps.txt` has a line for every single submission, and the caterer needs an exact guest list by 5 p.m. They charge per head, not per enthusiasm.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Each line of `/home/rsvps.txt` is one RSVP containing a guest's name (the whole line is the name).
2. Deduplicate and sort the names alphabetically, saving every unique name exactly once to `/home/guest-list.txt` (i.e. `guest-list.txt` in `/home`).
3. Sort in plain byte order, which is what `sort` does by default here: uppercase letters come before lowercase letters (`Zed` comes before `alice`).
4. Names are case-sensitive: `alice` and `Alice` are two different people (one of them simply refuses to use capital letters). Keep both.
5. Leave `/home/rsvps.txt` untouched.

# Example

For this `/home/rsvps.txt`:

```
Grandma
Bob
Grandma
alice
Bob
Grandma
```

`/home/guest-list.txt` should contain:

```
Bob
Grandma
alice
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/guest-list.txt`
- `wc -l /home/guest-list.txt`
