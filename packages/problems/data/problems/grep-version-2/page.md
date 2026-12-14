# Problem Statement

Good job on writing that script! Your team is very happy and the CI/CD pipeline is working like a charm now. Things were going great until one day, a new developer joined the team and immediately broke the pipeline.

You investigate and find that it was your script where the error occurred! You quickly check the commit history and discover the following:

File: `__about__.py`

```python
# __version__ = "1.0.0"
__version__ = "1.0.1"
```

The new developer added a comment to the line where the version is defined. This caused your script to fail because it extracted the wrong version string.

You quickly make a patch to `__about__.py`, but you realize this is not a sustainable solution. You need to extract the real final version robustly and save it to `/home/version.txt`.

# Instructions

1. Search for the file named `__about__.py` somewhere in the `/home` project directory tree (its path may contain spaces).
2. Extract the **last real value** assigned to the `__version__` variable in that file, ignoring comments and string-literal decoys.
3. Save **only** the version string (no extra text, no quotes) to `/home/version.txt`, leaving the project files untouched.

# Constraints

- There is only one `__about__.py` file in the project directory tree.
- The version is always declared in the variable called `__version__`.
- The `__version__` variable is not declared in any other file.
- The `__version__` variable is always assigned a string literal (single- or double-quoted), not an expression like `str("1.0.0")`.
- `__version__` may occur in comments or inside string literals—you must ignore those occurrences.
- `__version__` may be re-assigned later in `__about__.py`; extract the **last** real assignment.
- `__version__` may be assigned inside an indented block (such as `if __name__ == "__main__":`), so allow leading whitespace before `__version__`.
- The project does not place `__version__` inside multi-line strings (`"""` or `'''`).
- The version string can follow any format, e.g., `1.0.0`, `1.0.0-alpha`, `1.0.0-rc.1`, `1.0.0+build.1`, `1.0.0-rc.1+build.42`, etc.

# Example

File: `__about__.py`

```python
# Commented __version__ = '1.0.2'
"__version__ = '1.0.3'"
'__version__ = "1.0.4"'
__version__ = "1.0.4"
if __name__ == "__main__":
    __version__ = "1.0.5"
    # __version__ = "1.0.6"
    print(__version__)
```

Expected `/home/version.txt`:

```
1.0.5
```
