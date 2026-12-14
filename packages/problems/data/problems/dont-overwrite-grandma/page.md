# Problem Statement

Grandma has finally trusted you with `/home/recipes.txt`: her life's work, typed with one finger over three years, with caps lock on the entire time. There is exactly one copy. Grandma doesn't believe in backups. "Backups are for people who make mistakes, dear."

You want to leave your mark on the family legacy by adding one secret ingredient to the end of the file. Just remember what `>` did to your teenage poetry in Dear Diary. One wrong character and three generations of lasagna are gone, and you're spending every Christmas from now on alone. No pressure.

Append the line in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Append this exact line to the **end** of `/home/recipes.txt` (i.e. `recipes.txt` in `/home`):

   ```
   - 1 pinch of shell magic
   ```

2. End the line with a trailing newline (`recipes.txt` already ends with a newline, so your ingredient becomes line 33).
3. Keep all 32 existing lines in `/home/recipes.txt` completely unchanged and in their exact original order.
4. Leave every sibling file (`/home/shopping-list.txt` and `/home/secret-ingredient-ideas.txt`) untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect the end of Grandma's book:

- `tail -n 5 /home/recipes.txt`
- `wc -l /home/recipes.txt`
