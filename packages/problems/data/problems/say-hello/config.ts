import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "say-hello"

const config: ProblemConfig = {
  id: 1,
  slug: SLUG,
  title: "Say Hello to the Shell",
  description: `Print "Hello, World!" and save it to greeting.txt—your first step into the world of shell commands.`,
  difficulty: "easy",
  tags: ["shell-basics"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `echo "Hello, World!" > greeting.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `printf 'Hello, World!\\n' > /home/greeting.txt`,
    },
    {
      // Trap: wrong capitalization
      testcase: "all",
      pass: false,
      input: `echo "hello, world!" > greeting.txt`,
    },
    {
      // Trap: missing punctuation
      testcase: "all",
      pass: false,
      input: `echo "Hello World" > greeting.txt`,
    },
    {
      // Trap: modified/removed welcome file
      testcase: "all",
      pass: false,
      input: `echo "Hello, World!" > greeting.txt && rm hello-there.txt`,
    },
  ],
}

export default config
