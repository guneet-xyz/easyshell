import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "spaces-are-evil"

const config: ProblemConfig = {
  id: 32,
  slug: SLUG,
  title: "Spaces Are Evil",
  description: `"final report (FINAL) v2.txt". Who does this? Fix it. 😤`,
  difficulty: "medium",
  tags: ["shell-basics", "files", "scripting"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `for f in *\\ *; do [ -f "$f" ] && mv -- "$f" "$(printf '%s' "$f" | tr ' ' '_')"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find . -maxdepth 1 -type f -name '* *' | while IFS= read -r f; do base="\${f#./}"; mv -- "$base" "$(printf '%s' "$base" | tr ' ' '_')"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `ls | while IFS= read -r f; do
  case "$f" in
    *" "*) if [ -f "$f" ]; then mv -- "$f" "$(printf '%s' "$f" | sed 's/ /_/g')"; fi ;;
  esac
done`,
    },
    {
      // Regression: interactive PTY sessions with HOME=/home write /home/.ash_history
      testcase: "all",
      pass: true,
      input: `printf 'ls\\n' > /home/.ash_history && for f in *\\ *; do [ -f "$f" ] && mv -- "$f" "$(printf '%s' "$f" | tr ' ' '_')"; done`,
    },
    {
      // Trap: word splitting from unquoted $(ls)
      testcase: "all",
      pass: false,
      input: `for f in $(ls); do mv "$f" "$(echo $f | tr ' ' _)"; done`,
    },
    {
      // Trap: unquoted command substitution destination
      testcase: "all",
      pass: false,
      input: `for f in *\\ *; do [ -f "$f" ] && mv "$f" $(echo $f | tr ' ' _); done`,
    },
    {
      // Trap: missing [ -f "$f" ] renames the Marketing Assets directory
      testcase: "all",
      pass: false,
      input: `for f in *\\ *; do mv -- "$f" "$(printf '%s' "$f" | tr ' ' '_')"; done`,
    },
    {
      // Trap: missing -maxdepth 1 renames files inside subdirectories
      testcase: "all",
      pass: false,
      input: `find . -type f -name '* *' | while IFS= read -r f; do dir=$(dirname "$f"); base=$(basename "$f"); mv -- "$f" "$dir/$(printf '%s' "$base" | tr ' ' '_')"; done`,
    },
  ],
}

export default config
