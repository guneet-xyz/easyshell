# Problem Statement

Load shell variable assignments from `mission.env` and print a formatted briefing line.

# Requirements

- Read `mission.env` (a valid shell script containing `KEY=value` assignments, possibly with comments, blank lines, extra variables, and quoted values with spaces). It always defines `AGENT`, `TARGET`, and `DEADLINE`.
- Print exactly one line substituting each variable's unquoted value:
  ```
  Agent <AGENT>, your target is <TARGET>. You have until <DEADLINE>.
  ```

# Example

Input (`mission.env`):

```sh
AGENT=Nightshade
TARGET="the Golden Rubber Duck"
DEADLINE=midnight
```

Output:

```
Agent Nightshade, your target is the Golden Rubber Duck. You have until midnight.
```
