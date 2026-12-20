# Problem Statement

Execute `./deploy.sh` and capture its standard output and standard error into two separate log files.

# Requirements

- Run `./deploy.sh` from the current directory (`deploy.sh` may exit non-zero).
- Redirect standard output to `deploy.out` and standard error to `deploy.err`, overwriting both files if they already exist.
- Both files must exist afterwards even if a stream produces no output (resulting in an empty file).
- Print nothing to standard output and leave all other files untouched.
