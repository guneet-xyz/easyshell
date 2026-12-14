import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "word-up"

const config: ProblemConfig = {
  id: 43,
  slug: SLUG,
  title: "Word Up",
  description: `Which word could Shakespeare just not stop saying? Thou shalt find out. 📜`,
  difficulty: "hard",
  tags: ["text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `tr -cs 'A-Za-z' '\\n' < shakespeare.txt | tr 'A-Z' 'a-z' | grep -v '^$' | sort | uniq -c | sort -k1,1nr -k2 | head -n 5 | awk '{ print $2, $1 }' > top-words.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{ $0 = tolower($0); gsub(/[^a-z]+/, " "); for (i = 1; i <= NF; i++) c[$i]++ } END { for (w in c) print w, c[w] }' shakespeare.txt | sort -k2,2nr -k1,1 | head -n 5 > top-words.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `grep -oE '[A-Za-z]+' shakespeare.txt | tr '[:upper:]' '[:lower:]' | sort | uniq -c | sort -k1,1nr -k2 | head -n 5 | while read count word; do echo "$word $count"; done > top-words.txt`,
    },
    {
      // Trap: forgetting to lowercase merges nothing and outputs capitalized words
      testcase: "all",
      pass: false,
      input: `tr -cs 'A-Za-z' '\\n' < shakespeare.txt | grep -v '^$' | sort | uniq -c | sort -k1,1nr -k2 | head -n 5 | awk '{ print $2, $1 }' > top-words.txt`,
    },
    {
      // Trap: splitting only on spaces leaves punctuation attached to words
      testcase: "all",
      pass: false,
      input: `tr -s ' \\n' '\\n\\n' < shakespeare.txt | tr 'A-Z' 'a-z' | grep -v '^$' | sort | uniq -c | sort -k1,1nr -k2 | head -n 5 | awk '{ print $2, $1 }' > top-words.txt`,
    },
    {
      // Trap: forgetting to swap "<count> <word>" to "<word> <count>"
      testcase: "all",
      pass: false,
      input: `tr -cs 'A-Za-z' '\\n' < shakespeare.txt | tr 'A-Z' 'a-z' | grep -v '^$' | sort | uniq -c | sort -k1,1nr -k2 | head -n 5 > top-words.txt`,
    },
    {
      // Trap: global sort -nr reverses the 5th-place tie ("thou 40" ahead of "romeo 40")
      testcase: "all",
      pass: false,
      input: `grep -oE '[A-Za-z]+' shakespeare.txt | tr 'A-Z' 'a-z' | sort | uniq -c | sort -nr | head -n 5 | awk '{ print $2, $1 }' > top-words.txt`,
    },
  ],
}

export default config
