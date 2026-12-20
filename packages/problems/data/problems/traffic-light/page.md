# Problem Statement

Read a traffic light colour from `light.txt` and print the corresponding driver instruction.

# Requirements

- Read the single-line file `light.txt` in the current directory.
- Print exactly one line based on a case-sensitive match:

| `light.txt`   | Output            |
| ------------- | ----------------- |
| `red`         | `STOP`            |
| `yellow`      | `SLOW DOWN`       |
| `green`       | `GO`              |
| anything else | `CALL A MECHANIC` |

- Only exact lowercase words match; inputs such as `Red`, `GREEN`, or `purple` must print `CALL A MECHANIC`.
