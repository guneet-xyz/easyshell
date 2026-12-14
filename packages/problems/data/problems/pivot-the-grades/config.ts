import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "pivot-the-grades"

const AWK_PIVOT = (subjects: string, missing: string) => `
subjects=$(tail -n +2 scores.csv | cut -d, -f2 | ${subjects} | paste -sd, -)
tail -n +2 scores.csv | cut -d, -f1 | sort -u | awk -F, -v subjects="$subjects" '
  NR == FNR { if (FNR > 1) score[$1 FS $2] = $3; next }
  FNR == 1 { n = split(subjects, s, ","); printf "student"; for (i = 1; i <= n; i++) printf ",%s", s[i]; print "" }
  { printf "%s", $0; for (i = 1; i <= n; i++) { k = $0 FS s[i]; printf ",%s", ${missing} }; print "" }
' scores.csv - > ledger.csv
`

const config: ProblemConfig = {
  id: 72,
  slug: SLUG,
  title: "Pivot the Grades",
  description: `Grandma wants a table, not a list. Spin it around! 🔄`,
  difficulty: "hard",
  tags: ["csv", "json", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: AWK_PIVOT("sort -u", `(k in score) ? score[k] : "-"`),
    },
    {
      testcase: "all",
      pass: true,
      input: `tail -n +2 /home/scores.csv | jq -Rrn '[inputs | split(",")] as $rows | ($rows | map(.[1]) | unique) as $subjects | (["student"] + $subjects | join(",")), ($rows | group_by(.[0])[] | .[0][0] as $student | (map({(.[1]): .[2]}) | add) as $scores | [$student] + [$subjects[] | $scores[.] // "-"] | join(","))' > /home/ledger.csv`,
    },
    {
      // Trap: preserves first-seen subject order instead of sorting alphabetically
      testcase: "all",
      pass: false,
      input: AWK_PIVOT(`awk '!seen[$0]++'`, `(k in score) ? score[k] : "-"`),
    },
    {
      // Trap: awk falsy-zero bug turns score 0 into '-'
      testcase: "all",
      pass: false,
      input: AWK_PIVOT("sort -u", `score[k] ? score[k] : "-"`),
    },
    {
      // Trap: prints empty cells instead of '-' for missing scores
      testcase: "all",
      pass: false,
      input: AWK_PIVOT("sort -u", `score[k]`),
    },
  ],
}

export default config
