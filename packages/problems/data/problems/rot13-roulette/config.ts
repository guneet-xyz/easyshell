import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "rot13-roulette"

const config: ProblemConfig = {
  id: 84,
  slug: SLUG,
  title: "ROT13 Roulette",
  description: `Your nerdy friend encrypted the party address with ROT13. Twice would've been funnier. 🎲`,
  difficulty: "easy",
  tags: ["encoding", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `tr 'A-Za-z' 'N-ZA-Mn-za-m' < invitation.txt > decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat invitation.txt | tr 'a-zA-Z' 'n-za-mN-ZA-M' > /home/decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed 'y/ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/NOPQRSTUVWXYZABCDEFGHIJKLMnopqrstuvwxyzabcdefghijklm/' invitation.txt > decoded.txt`,
    },
    {
      // Trap: only rotates lowercase letters, leaving uppercase encrypted
      testcase: "all",
      pass: false,
      input: `tr 'a-z' 'n-za-m' < invitation.txt > decoded.txt`,
    },
    {
      // Trap: rotates digits too, corrupting addresses, times, and Wi-Fi password
      testcase: "all",
      pass: false,
      input: `tr 'A-Za-z0-9' 'N-ZA-Mn-za-m5-90-4' < invitation.txt > decoded.txt`,
    },
  ],
}

export default config
