# Problem Statement

Find the 3 most-played songs in `plays.log` and print each with its play count.

# Requirements

- Read `plays.log`, where each line is a complete song title representing one play.
- Print exactly 3 lines formatted as `<count> <title>` (a single space between count and title, with no leading spaces).
- Order by play count descending; break ties by title in ascending ASCII byte order (digits before uppercase, uppercase before lowercase).

# Example

Input (`plays.log`):

```
Reptilia
Someday
Last Nite
Someday
Reptilia
Hard to Explain
Reptilia
Last Nite
```

Output:

```
3 Reptilia
2 Last Nite
2 Someday
```
