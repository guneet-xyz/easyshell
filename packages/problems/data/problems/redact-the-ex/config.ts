import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "redact-the-ex"

const config: ProblemConfig = {
  id: 44,
  slug: SLUG,
  title: "Redact the Ex",
  description: `Your best-man speech mentions the groom's ex 14 times. The wedding starts in an hour. 💍`,
  difficulty: "easy",
  tags: ["text-processing", "regex"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `sed -i 's/Kevin/[REDACTED]/g' speech.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed 's/Kevin/[REDACTED]/g' speech.txt > tmp && mv tmp speech.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{ gsub(/Kevin/, "[REDACTED]"); print }' speech.txt > speech.new && mv speech.new speech.txt`,
    },
    {
      // Regression: live PTY sessions create shell/tool history dotfiles under /home
      testcase: "all",
      pass: true,
      input: `printf 'ls\\n' > /home/.ash_history && sed -i 's/Kevin/[REDACTED]/g' speech.txt`,
    },
    {
      // Trap: missing 'g' flag misses second/third Kevin on the same line
      testcase: "all",
      pass: false,
      input: `sed -i 's/Kevin/[REDACTED]/' speech.txt`,
    },
    {
      // Trap: omitting -i prints to stdout without editing /home/speech.txt
      testcase: "all",
      pass: false,
      input: `sed 's/Kevin/[REDACTED]/g' speech.txt`,
    },
    {
      // Trap: writing to another file leaves speech.txt unredacted and creates an extra file
      testcase: "all",
      pass: false,
      input: `sed 's/Kevin/[REDACTED]/g' speech.txt > redacted.txt`,
    },
    {
      // Trap: word boundary \b misses #TeamKevin, Kevinators, Kevinology, KevinCon
      testcase: "all",
      pass: false,
      input: `sed -i 's/\\bKevin\\b/[REDACTED]/g' speech.txt`,
    },
    {
      // Trap: wildcard *.txt corrupts sibling /home/seating-chart.txt
      testcase: "all",
      pass: false,
      input: `sed -i 's/Kevin/[REDACTED]/g' *.txt`,
    },
  ],
}

export default config
