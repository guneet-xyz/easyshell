# Problem Statement

You've decided to start journaling. Therapists recommend it, influencers swear by it, and your houseplant has stopped listening to you. There's just one condition: you refuse to leave the terminal. No notebook, no app, no scented gel pens. Just you, a blinking cursor and your feelings.

There's a catch. Sitting in `/home/diary.txt` right now is your old diary from your teenage years, full of poetry about Kevin. (Sample couplet: _"Kevin, Kevin, you're my sun / you texted back, now I'm undone."_) Nobody can ever read that. Today's entry goes in, and the poetry goes away. Forever.

Complete the redirection inside your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Write **exact** text (followed by a trailing newline) into `/home/diary.txt` (i.e. `diary.txt` in `/home`):

   ```
   Dear Diary, today I learned redirection.
   ```

2. Replace the existing contents of `/home/diary.txt` completely—not a single word of the old poetry about Kevin may survive.
3. Leave every other file (including `/home/grocery-list.txt`) completely untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your diary right in the terminal:

- `cat /home/diary.txt`
- `wc -l /home/diary.txt`
