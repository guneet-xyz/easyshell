import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "comma-chaos"

const config: ProblemConfig = {
  id: 73,
  slug: SLUG,
  title: "Comma Chaos",
  description: `Somebody put commas inside the CSV fields. Chaos ensues. 🌀`,
  difficulty: "hard",
  tags: ["csv", "text-processing", "regex"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `awk -F'"' -v OFS='"' '{for (i = 2; i <= NF; i += 2) gsub(/,/, ";", $i)} 1' venues.csv | cut -d, -f2 | grep -cx '"Portland; OR"' > portland-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{
  field = 1; quoted = 0; city = ""
  for (i = 1; i <= length($0); i++) {
    c = substr($0, i, 1)
    if (c == "\\"") quoted = !quoted
    else if (c == "," && !quoted) field++
    else if (field == 2) city = city c
  }
  if (city == "Portland, OR") count++
} END { print count + 0 }' /home/venues.csv > /home/portland-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed -E 's/^("[^"]*"|[^",]*),//' venues.csv | grep -c '^"Portland, OR",' > portland-count.txt`,
    },
    {
      // Trap: plain grep counts mentions of Portland, OR in venue names and notes
      testcase: "all",
      pass: false,
      input: `grep -c 'Portland, OR' venues.csv > portland-count.txt`,
    },
    {
      // Trap: ^[^,]* fails on quoted venue names containing commas
      testcase: "all",
      pass: false,
      input: `grep -c '^[^,]*,"Portland, OR"' venues.csv > portland-count.txt`,
    },
    {
      // Trap: naive cut -d, splits on commas inside quotes
      testcase: "all",
      pass: false,
      input: `cut -d, -f2 venues.csv | grep -cx '"Portland' > portland-count.txt`,
    },
  ],
}

export default config
