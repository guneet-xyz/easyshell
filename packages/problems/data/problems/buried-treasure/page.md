# Problem Statement

Captain Shellbeard is back, and this time he's brought a treasure map. Unfortunately, the Captain learned about JSON from a bottle that washed ashore, and he took to it a little too enthusiastically.

The map in `/home/map.json` is nested deeper than the Mariana Trench: seas contain islands, islands contain caves, caves contain chests, and chests contain... more chests. Somewhere in all of that, every key named `gold` marks a pile of loot.

The crew wants to know how rich they're about to be before they start digging. The parrot keeps squawking a number, but you've learned not to trust the parrot.

```json
{
  "gold": 50,
  "islands": [
    { "name": "Bash Island", "gold": 100 },
    { "name": "Zsh Atoll", "gold": 250, "rum": 3 }
  ],
  "ship": { "name": "The Segfault", "gold": 75 }
}
```

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. The map is `/home/map.json`, a single JSON value with objects and arrays nested to any depth.
2. Find every key named **exact** `gold` at any depth, including in objects inside arrays. The match is case-sensitive: keys like `golden`, `gold_count`, or `Gold` are not gold.
3. Only JSON number values count. A `gold` key whose value is a string, `null`, an array, an object, or anything else that isn't a number is worth nothing. Text that merely mentions `"gold"` inside a string value doesn't count either.
4. Sum all those numbers and save the single integer (or `0` if none exist) to `/home/total-gold.txt` (i.e. `total-gold.txt` in `/home`).
5. Leave `/home/map.json` untouched.

# Example

For the map above, `/home/total-gold.txt` should contain:

```
475
```

> **Note:** the Captain formats his JSON however he likes. Sometimes it's pretty, sometimes it's all on one line, and sometimes there's a space before the colon. Arr.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/total-gold.txt`
