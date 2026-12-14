# Problem Statement

Your friend Dave works in accounting. Your friend Dave is also, in his own words, "a deep-cover operative for an agency so secret it doesn't have a name". Dave sends you missions. You have stopped asking questions.

Today's batch of four missions arrived in `/home/missions/`: `01-nightshade.env`, `02-moonpie.env`, `03-duck.env`, and `04-bagel.env`. Each file is made of valid shell `KEY=value` assignments (some with comments, blank lines, extra variables, and single- or double-quoted values containing spaces). A real agent doesn't squint at the files and copy values by hand—a real agent loads the variables straight into the shell and compiles the briefing like a professional. Dave will be watching. (He won't. He's at lunch.)

Compile the briefing in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. For each `.env` file in `/home/missions/` in alphabetical order (`01-nightshade.env` through `04-bagel.env`), load its variables into your shell using `.` (dot sourcing).
2. Format one briefing line per mission with each placeholder replaced by its variable value:

   ```
   Agent <AGENT>, your target is <TARGET>. You have until <DEADLINE>.
   ```

3. Values wrapped in quotes in the `.env` file must be printed **without** their surrounding quotes (for example, `TARGET="the Golden Rubber Duck"` becomes `the Golden Rubber Duck`).
4. Save all four briefing lines (in filename order, one per line) to `/home/briefing.txt` (i.e. `briefing.txt` in `/home`).
5. Leave all files in `/home/missions/` completely untouched.

# Example

For a mission file containing:

```sh
AGENT=Nightshade
TARGET=Kevin
DEADLINE=midnight
```

its line in `/home/briefing.txt` is:

```
Agent Nightshade, your target is Kevin. You have until midnight.
```

> **Note:** This message will not self-destruct. Dave still hasn't figured out how to do that.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your compiled briefing:

- `cat /home/briefing.txt`
- `wc -l /home/briefing.txt`
