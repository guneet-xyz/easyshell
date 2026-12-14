# Problem Statement

Your CI/CD pipeline needs to know the version of your Python package. The version is set in a variable called `__version__` inside a file named `__about__.py`. The catch? You have no idea where this file is hiding (and its path may contain spaces)! Your mission: find the file, extract the version, and save it to `/home/version.txt` so your pipeline can do its thing.

# Instructions

1. Search for a file named `__about__.py` somewhere in the `/home` project directory tree.
2. Once found, extract the value assigned to the `__version__` variable in that file.
3. Save **only** the version string (no extra text, no quotes) to `/home/version.txt`, leaving the project files untouched.

# Constraints

- There is only one `__about__.py` file in the project directory tree.
- The version is defined in the format `__version__ = "X.Y.Z"` (where `X`, `Y`, and `Z` are numeric values that may have multiple digits).
- There are no other variables or strings in `__about__.py` that match this pattern.

# Example

File: `__about__.py`

```python
# My Awesome Package
__version__ = "1.0.0"
```

Expected `/home/version.txt`:

```
1.0.0
```
