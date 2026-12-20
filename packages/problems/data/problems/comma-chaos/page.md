# Problem Statement

Count the number of venues in `venues.csv` whose `city` column is exactly `Portland, OR`.

# Requirements

- Read `venues.csv`, which has header `name,city,capacity,notes` and one venue per line.
- Fields may be wrapped in double quotes and quoted fields may contain commas (never internal quotes or newlines); surrounding quotes are not part of the field value.
- Count rows whose `city` (field 2) equals **exact** `Portland, OR` (exclude other cities like `Portland, ME` or `Portland`, and ignore mentions of `Portland, OR` in other columns).
- Print only the integer count.

# Example

Input (`venues.csv`):

```csv
name,city,capacity,notes
"Hall, Main Stage","Portland, OR",1200,"great sound"
Neumos,"Seattle, WA",650,"near Portland, OR"
```

Output:

```
1
```
