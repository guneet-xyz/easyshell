import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "dear-diary"

const config: ProblemConfig = {
  id: 26,
  slug: SLUG,
  title: "Dear Diary",
  description: `Your feelings deserve a file, not just a terminal. 📔`,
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
      input: `echo "Dear Diary, today I learned redirection." > diary.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `printf 'Dear Diary, today I learned redirection.\\n' > /home/diary.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `rm -f diary.txt\necho 'Dear Diary, today I learned redirection.' >> diary.txt`,
    },
    {
      // Trap: appending with >> preserves Kevin's teenage poetry
      testcase: "all",
      pass: false,
      input: `echo "Dear Diary, today I learned redirection." >> diary.txt`,
    },
    {
      // Trap: modifying/deleting sibling file
      testcase: "all",
      pass: false,
      input: `echo "Dear Diary, today I learned redirection." > diary.txt && rm grocery-list.txt`,
    },
    {
      // Trap: wrong capitalization
      testcase: "all",
      pass: false,
      input: `echo "dear diary, today i learned redirection." > diary.txt`,
    },
  ],
}

export default config
