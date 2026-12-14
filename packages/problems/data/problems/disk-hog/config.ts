import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "disk-hog"

const config: ProblemConfig = {
  id: 65,
  slug: SLUG,
  title: "Disk Hog",
  description: `The shared server is full again. Somebody is hoarding. Name and shame. 🐷`,
  difficulty: "medium",
  tags: ["storage", "files"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `du -s home-dirs/*/ | sort -n | tail -n 1 | cut -f 2 | xargs basename > hog.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find home-dirs -type f -exec stat -c '%s %n' {} + | awk '{ split($2, path, "/"); total[path[2]] += $1 } END { for (name in total) print total[name], name }' | sort -n | tail -n 1 | cut -d ' ' -f 2 > /home/hog.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cd home-dirs && for d in *; do printf '%s %s\\n' "$(du -s "$d" | cut -f 1)" "$d"; done | sort -n | tail -n 1 | cut -d ' ' -f 2 > /home/hog.txt`,
    },
    {
      // Trap: picks owner of the single largest file (alice, 80KB) instead of largest total (dave, 145KB)
      testcase: "all",
      pass: false,
      input: `find home-dirs -type f -exec stat -c '%s %n' {} + | sort -n | tail -n 1 | cut -d / -f 2 > hog.txt`,
    },
    {
      // Trap: writes full path home-dirs/dave/ instead of just the teammate name
      testcase: "all",
      pass: false,
      input: `du -s home-dirs/*/ | sort -n | tail -n 1 | cut -f 2 > hog.txt`,
    },
    {
      // Trap: head -n 1 picks the smallest user (boss) instead of the largest (dave)
      testcase: "all",
      pass: false,
      input: `du -s home-dirs/*/ | sort -n | head -n 1 | cut -f 2 | xargs basename > hog.txt`,
    },
    {
      // Trap: globbing home-dirs/*/* skips hidden .npm/ inside dave/, misidentifying alice as the hog
      testcase: "all",
      pass: false,
      input: `for d in home-dirs/*; do echo "$(du -sc "$d"/* 2>/dev/null | tail -n 1 | cut -f 1) $(basename "$d")"; done | sort -n | tail -n 1 | cut -d ' ' -f 2 > hog.txt`,
    },
  ],
}

export default config
