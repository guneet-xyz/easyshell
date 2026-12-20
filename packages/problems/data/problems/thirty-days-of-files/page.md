# Problem Statement

Generate one placeholder journal file per day inside `journal/` based on the day count in `days.txt`.

# Requirements

- Read the integer `N` (`1` to `31`) from `days.txt` in the current directory.
- Create `journal/` if it does not already exist.
- For every day from `1` through `N`, create or overwrite `journal/day-NN.txt` where `NN` is zero-padded to two digits (`day-01.txt`, `day-02.txt`, …, `day-10.txt`).
- Write exactly one line followed by a newline to each file: `Day <day>: TODO` **without** zero-padding (e.g., `Day 7: TODO`).
- Leave all existing files outside `journal/` untouched and do not create extra files.

# Example

When `days.txt` contains `2`:

- `journal/day-01.txt` → `Day 1: TODO`
- `journal/day-02.txt` → `Day 2: TODO`
