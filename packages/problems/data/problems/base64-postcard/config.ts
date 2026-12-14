import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "base64-postcard"

const config: ProblemConfig = {
  id: 83,
  slug: SLUG,
  title: "Base64 Postcard",
  description: `Your pen pal only writes in base64. Very romantic. 💌`,
  difficulty: "easy",
  tags: ["encoding"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `base64 -d postcard.txt > decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat postcard.txt | base64 -d > /home/decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `tr -d '\\n' < postcard.txt | base64 -d > decoded.txt`,
    },
    {
      // Trap: forgot to decode (copied raw base64)
      testcase: "all",
      pass: false,
      input: `cat postcard.txt > decoded.txt`,
    },
    {
      // Trap: omitted -d (encoded twice instead of decoding)
      testcase: "all",
      pass: false,
      input: `base64 postcard.txt > decoded.txt`,
    },
  ],
}

export default config
