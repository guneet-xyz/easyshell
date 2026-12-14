import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "cat-out-loud"

const config: ProblemConfig = {
  id: 2,
  slug: SLUG,
  title: "Read a File",
  description: `Bring the contents of notes.txt into your terminal view and save an exact transcript—no GUIs allowed! 🖥️`,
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
      input: `cat notes.txt > transcript.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat /home/notes.txt > /home/transcript.txt`,
    },
    {
      // Trap: echoing the filename instead of reading its contents
      testcase: "all",
      pass: false,
      input: `echo notes.txt > transcript.txt`,
    },
    {
      // Trap: partial copy with head
      testcase: "all",
      pass: false,
      input: `head -n 5 notes.txt > transcript.txt`,
    },
    {
      // Trap: moving notes.txt destroys the original file
      testcase: "all",
      pass: false,
      input: `mv notes.txt transcript.txt`,
    },
  ],
}

export default config
