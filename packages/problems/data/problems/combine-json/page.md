# Problem Statement

Merge all individual product JSON files under `products/` into a single sorted JSON array saved as `products.json`.

# Requirements

- Recursively find every `.json` file under `products/` (including nested subdirectories whose names may contain spaces). Each file contains a single product JSON object with an `id` field.
- Combine all objects into one JSON array sorted by `id` in ascending order.
- Write the pretty-printed JSON array (two-space indentation) to `products.json` in the current directory, leaving all existing files untouched.
