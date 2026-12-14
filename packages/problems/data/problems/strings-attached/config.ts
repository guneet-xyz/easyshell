import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "strings-attached"

const config: ProblemConfig = {
  id: 86,
  slug: SLUG,
  title: "Strings Attached",
  description: `The admin password is somewhere inside this binary. Probably. 🧵`,
  difficulty: "easy",
  tags: ["encoding", "regex", "security"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `strings app.bin | grep '^PASSWORD=' | cut -d= -f2- > password.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `strings app.bin | sed -n 's/^PASSWORD=//p' > /home/password.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -a -o '[[:print:]]*PASSWORD=[[:print:]]*' app.bin | grep '^PASSWORD=' | cut -c10- > password.txt`,
    },
    {
      // Trap: unanchored grep PASSWORD returns decoys + PASSWORD= prefix
      testcase: "all",
      pass: false,
      input: `strings app.bin | grep PASSWORD > password.txt`,
    },
    {
      // Trap: grep -a -o 'PASSWORD=...' matches decoys like OLD_PASSWORD=... and error: set PASSWORD=...
      testcase: "all",
      pass: false,
      input: `grep -a -o 'PASSWORD=[[:print:]]*' app.bin | cut -d= -f2- > password.txt`,
    },
    {
      // Trap: cut -d= -f2 without trailing '-' truncates password containing '=' to just 'x'
      testcase: "all",
      pass: false,
      input: `strings app.bin | grep '^PASSWORD=' | cut -d= -f2 > password.txt`,
    },
    {
      // Trap: unanchored grep 'PASSWORD=' | tail -n 1 picks a decoy string instead of ^PASSWORD=
      testcase: "all",
      pass: false,
      input: `strings app.bin | grep 'PASSWORD=' | tail -n 1 | cut -d= -f2- > password.txt`,
    },
  ],
}

export default config
