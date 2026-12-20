# Problem Statement

Sum every numeric `gold` value found at any nesting depth inside `map.json`.

# Requirements

- Parse `map.json`, a JSON document containing arbitrarily nested objects and arrays (with arbitrary whitespace/formatting).
- Find every object property whose key is **exact** case-sensitive `gold` at any depth (ignore keys like `golden`, `gold_count`, or `Gold`).
- Include only values that are JSON numbers (all are integers); ignore strings, `null`, other types, and occurrences of `gold` inside string values.
- Print only the integer sum, or `0` if no matching numeric `gold` values exist.

# Example

For `{"gold": 50, "islands": [{"gold": 100}, {"gold": "none"}]}`, output:

```
150
```
