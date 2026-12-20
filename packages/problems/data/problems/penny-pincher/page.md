# Problem Statement

Calculate the total amount spent in the `coffee` category from `expenses.csv`.

# Requirements

- Read `expenses.csv`, which has header `date,category,amount` and plain comma-separated values (no commas or quotes inside fields).
- Sum the `amount` values of all rows whose `category` is **exactly** `coffee` (exclude partial matches such as `coffee beans` or `iced coffee`).
- Print the total formatted to **exactly two decimal places** (e.g., `7.50`), or `0.00` if no rows match.

# Example

Input (`expenses.csv`):

```csv
date,category,amount
2026-03-01,coffee,4.50
2026-03-01,coffee beans,18.99
2026-03-02,coffee,3
```

Output:

```
7.50
```
