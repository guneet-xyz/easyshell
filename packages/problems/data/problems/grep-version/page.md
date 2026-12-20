# Problem Statement

Find the package metadata file `__about__.py` in the project directory tree and print its version number.

# Requirements

- Recursively locate the single `__about__.py` file in the current directory tree.
- Extract the version string assigned in the format `__version__ = "X.Y.Z"` (where `X`, `Y`, and `Z` are numeric values of any length).
- Print only the version string, with no quotes or extra text.

# Example

`__about__.py`:

```python
__version__ = "1.0.0"
```

Output:

```
1.0.0
```
