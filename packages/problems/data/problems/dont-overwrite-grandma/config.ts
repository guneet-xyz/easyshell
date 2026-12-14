import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "dont-overwrite-grandma"

const config: ProblemConfig = {
  id: 27,
  slug: SLUG,
  title: "Don't Overwrite Grandma",
  description: `Add your secret ingredient to Grandma's recipe book. Do NOT lose her lasagna. 👵`,
  difficulty: "easy",
  tags: ["shell-basics", "files"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `echo "- 1 pinch of shell magic" >> recipes.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `printf '%s\\n' '- 1 pinch of shell magic' >> /home/recipes.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat >> recipes.txt <<'EOF'\n- 1 pinch of shell magic\nEOF`,
    },
    {
      // Trap: overwriting Grandma's recipe book with >
      testcase: "all",
      pass: false,
      input: `echo "- 1 pinch of shell magic" > recipes.txt`,
    },
    {
      // Trap: prepending instead of appending
      testcase: "all",
      pass: false,
      input: `{ echo "- 1 pinch of shell magic"; cat recipes.txt; } > new.txt && mv new.txt recipes.txt`,
    },
    {
      // Trap: appending twice
      testcase: "all",
      pass: false,
      input: `echo "- 1 pinch of shell magic" >> recipes.txt && echo "- 1 pinch of shell magic" >> recipes.txt`,
    },
  ],
}

export default config
