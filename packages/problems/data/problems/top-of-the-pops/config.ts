import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "top-of-the-pops"

const config: ProblemConfig = {
  id: 42,
  slug: SLUG,
  title: "Top of the Pops",
  description: `Your music app's Year-in-Review is due tomorrow. You have a log file and a dream. 🎧`,
  difficulty: "medium",
  tags: ["text-processing", "logs"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `sort plays.log | uniq -c | sort -k1,1nr -k2 | head -n 3 | sed 's/^ *//' > top-songs.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk '{ c[$0]++ } END { for (s in c) print c[s], s }' plays.log | sort -k1,1nr -k2 | head -n 3 > top-songs.txt`,
    },
    {
      // Trap: leading spaces from uniq -c + global -nr reverses alphabetical tie-break
      testcase: "all",
      pass: false,
      input: `sort plays.log | uniq -c | sort -nr | head -n 3 > top-songs.txt`,
    },
    {
      // Trap: global -nr puts "Summer of '69" ahead of "7 Rings" and "Bohemian Rhapsody" on the 14-play tie
      testcase: "all",
      pass: false,
      input: `sort plays.log | uniq -c | sort -nr | head -n 3 | sed 's/^ *//' > top-songs.txt`,
    },
    {
      // Trap: forgetting head -n 3 outputs all 15 songs
      testcase: "all",
      pass: false,
      input: `sort plays.log | uniq -c | sort -k1,1nr -k2 | sed 's/^ *//' > top-songs.txt`,
    },
    {
      // Trap: omitting -n sorts unpadded counts lexicographically ("9" ahead of "18")
      testcase: "all",
      pass: false,
      input: `awk '{ c[$0]++ } END { for (s in c) print c[s], s }' plays.log | sort -k1,1r -k2 | head -n 3 > top-songs.txt`,
    },
  ],
}

export default config
