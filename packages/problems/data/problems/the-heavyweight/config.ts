import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "the-heavyweight"

const config: ProblemConfig = {
  id: 62,
  slug: SLUG,
  title: "The Heavyweight",
  description: `Disk usage: 99%. Somewhere in there is a file that's been eating well. 🍔`,
  difficulty: "easy",
  tags: ["files", "storage"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `find storage -type f -exec stat -c '%s %n' {} + | sort -n | tail -n 1 | cut -d ' ' -f 2- > heaviest.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find /home/storage -type f | while IFS= read -r f; do printf '%s %s\\n' "$(wc -c < "$f")" "$f"; done | sort -n | tail -n 1 | cut -d ' ' -f 2- > /home/heaviest.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find storage -type f -exec ls -S {} + | head -n 1 > heaviest.txt`,
    },
    {
      // Trap: ls -S storage only looks at top-level entries and skips hidden dirs
      testcase: "all",
      pass: false,
      input: `ls -S storage | head -n 1 > heaviest.txt`,
    },
    {
      // Trap: du -a includes directory totals (returns 'storage' instead of a file)
      testcase: "all",
      pass: false,
      input: `du -a storage | sort -n | tail -n 1 | cut -f 2 > heaviest.txt`,
    },
    {
      // Trap: plain xargs splits paths containing spaces
      testcase: "all",
      pass: false,
      input: `find storage -type f | xargs ls -S 2>/dev/null | head -n 1 > heaviest.txt`,
    },
    {
      // Trap: cut -f 2 without trailing '-' truncates spaced path
      testcase: "all",
      pass: false,
      input: `find storage -type f -exec stat -c '%s %n' {} + | sort -n | tail -n 1 | cut -d ' ' -f 2 > heaviest.txt`,
    },
  ],
}

export default config
