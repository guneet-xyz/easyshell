# Problem Statement

You have a bunch of product JSON files inside the `/home/products/` folder (including nested subdirectories whose names may contain spaces). Each file contains a single product JSON object. Your task is to combine all of these product JSON files into a single JSON array and save it as `/home/products.json`.

# Instructions

1. Find all `.json` files anywhere inside `/home/products/` (including nested and spaced subdirectories).
2. Combine the contents of those JSON files into a single JSON array.
3. Sort the array by `id` in ascending numeric order.
4. Save the array to `/home/products.json`, leaving all files inside `/home/products/` untouched.
