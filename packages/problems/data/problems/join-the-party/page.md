# Problem Statement

Join `customers.csv` and `orders.csv` to compute total spending per customer, sorted from highest to lowest.

# Requirements

- Read `customers.csv` (`customer_id,name`, unique names) and `orders.csv` (`order_id,customer_id,amount`); both have headers, plain comma-separated fields (no embedded commas or quotes), and rows in arbitrary order.
- Sum `amount` for each customer who has **at least one order** (omit customers with zero orders).
- Print one line per qualifying customer as `<name>,<total>` with no header row and totals formatted to **exactly two decimal places** (e.g., `421.00`, `7.50`).
- Sort by total descending, breaking ties by `name` in ascending ASCII order.

# Example

Output:

```csv
Alice,421.00
Bob,12.50
```
