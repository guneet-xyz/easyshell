# Problem Statement

To save money, the city replaced the traffic light controller at its busiest junction with a shell script. The intern who wrote it has since quit to "pursue a career in vibe coding", and the controller now consists of a single comment: `# TODO: the rest`.

The good news: the hardware still logs every signal change into `/home/signals.txt` (one colour per line, including a few suspiciously broken readings like `purple`, `Red`, and `GREEN`). The bad news: the drivers below have no idea what those readings mean, and they're getting creative. Translate every signal into a clear driver action before somebody turns the junction into a demolition derby.

Run the translation in your live terminal, save the resulting actions to `/home/actions.txt`, and click **Evaluate Environment** to grade your work.

# Instructions

1. Read `/home/signals.txt` line by line (in its exact original order).
2. Translate each line according to this **case-sensitive** table:

   | Signal in `/home/signals.txt` | Output line in `/home/actions.txt` |
   | ----------------------------- | ---------------------------------- |
   | `red`                         | `STOP`                             |
   | `yellow`                      | `SLOW DOWN`                        |
   | `green`                       | `GO`                               |
   | anything else                 | `CALL A MECHANIC`                  |

3. Colours are strictly case-sensitive: only exact lowercase `red`, `yellow`, and `green` count. `Red`, `GREEN`, and `purple` all become `CALL A MECHANIC`.
4. Save all 8 translated actions (one per line, matching the order of `/home/signals.txt`) to `/home/actions.txt` (i.e. `actions.txt` in `/home`).
5. Leave `/home/signals.txt` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, compare signals and actions side by side:

- `paste /home/signals.txt /home/actions.txt`
- `wc -l /home/actions.txt`
