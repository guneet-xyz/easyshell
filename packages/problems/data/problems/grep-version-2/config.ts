import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "grep-version-2"

const config: ProblemConfig = {
  id: 16,
  slug: SLUG,
  title: "Grep Version 2",
  description: "Extract the final version number from your project.",
  difficulty: "hard",
  tags: ["regex", "files", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `cat "$(find . -name __about__.py)" | grep -P '^\\s*__version__\\s*=\\s*.*' | tail -n 1 | grep -oP '(?<=["'\\''])(.*)(?=["'\\''])' > version.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -E '^[[:space:]]*__version__[[:space:]]*=' "$(find /home -name __about__.py)" | tail -n 1 | sed -E "s/^[^'\\"]*['\\"]([^'\\"]*)['\\"].*/\\1/" > /home/version.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk -F '["'\\'']' '/^[[:space:]]*__version__[[:space:]]*=/ { v = $2 } END { print v }' "$(find . -name __about__.py)" > version.txt`,
    },
    {
      // Trap: naive X.Y.Z grep catches comments, decoys, and truncates -rc.1+build.42
      testcase: "all",
      pass: false,
      input: `grep -oE '[0-9]+\\.[0-9]+\\.[0-9]+' "$(find . -name __about__.py)" | tail -n 1 > version.txt`,
    },
    {
      // Trap: unanchored __version__ captures trailing commented `# __version__ = "99.9.9"`
      testcase: "all",
      pass: false,
      input: `grep '__version__' "$(find . -name __about__.py)" | tail -n 1 | sed -E "s/^[^'\\"]*['\\"]([^'\\"]*)['\\"].*/\\1/" > version.txt`,
    },
    {
      // Trap: forgetting tail -n 1 outputs multiple assignments
      testcase: "all",
      pass: false,
      input: `grep -E '^[[:space:]]*__version__[[:space:]]*=' "$(find . -name __about__.py)" | sed -E "s/^[^'\\"]*['\\"]([^'\\"]*)['\\"].*/\\1/" > version.txt`,
    },
    {
      // Trap: unquoted $(find ...) breaks on space in `parrot party`
      testcase: "all",
      pass: false,
      input: `awk -F '["'\\'']' '/^[[:space:]]*__version__[[:space:]]*=/ { v = $2 } END { print v }' $(find . -name __about__.py) > version.txt`,
    },
  ],
}

export default config
