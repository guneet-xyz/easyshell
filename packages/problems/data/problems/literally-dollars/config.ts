import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "literally-dollars"

const LINES = [
  "#!/bin/sh",
  "# pay-day.sh: pays whoever runs it. What could possibly go wrong?",
  'echo "Paying $USER on $(date +%A)..."',
  'echo "Signed off by: `whoami`"',
  "printf 'Amount: $1,000,000\\nStatus: \"definitely pending\"\\n'",
  'echo "Grandma\'s cut: \\$5 (she insisted)"',
]
const PAY_DAY = LINES.map((line) => `${line}\n`).join("")

function singleQuote(text: string) {
  return `'${text.replaceAll("'", `'\\''`)}'`
}

const config: ProblemConfig = {
  id: 33,
  slug: SLUG,
  title: "Literally Dollars",
  description: `Write a script with the shell, without the shell eating your dollar signs. 💸`,
  difficulty: "medium",
  tags: ["shell-basics", "scripting"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `cat > pay-day.sh <<'EOF'\n${PAY_DAY}EOF`,
    },
    {
      testcase: "all",
      pass: true,
      input: `printf '%s\\n' ${LINES.map(singleQuote).join(" ")} > /home/pay-day.sh`,
    },
    {
      testcase: "all",
      pass: true,
      input: `rm -f pay-day.sh\nwhile IFS= read -r line; do printf '%s\\n' "$line" >> pay-day.sh; done <<\\PAYDAY\n${PAY_DAY}PAYDAY`,
    },
    {
      // Trap: unquoted <<EOF expands $USER, $(date +%A), `whoami`, $1, and \$5
      testcase: "all",
      pass: false,
      input: `cat > pay-day.sh <<EOF\n${PAY_DAY}EOF`,
    },
    {
      // Trap: appending with >> preserves the old botched pay-day.sh
      testcase: "all",
      pass: false,
      input: `cat >> pay-day.sh <<'EOF'\n${PAY_DAY}EOF`,
    },
  ],
}

export default config
