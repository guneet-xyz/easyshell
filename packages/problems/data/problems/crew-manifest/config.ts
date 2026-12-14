import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "crew-manifest"

const config: ProblemConfig = {
  id: 39,
  slug: SLUG,
  title: "Crew Manifest",
  description: `Who's actually on this spaceship? Captain Shellbeard would like to know. 🚀`,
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
      input: `grep -v '^#' manifest.txt | cut -d: -f1 > crew-names.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `awk -F: '!/^#/ { print $1 }' manifest.txt > crew-names.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sed -e '/^#/d' -e 's/:.*//' manifest.txt > crew-names.txt`,
    },
    {
      // Trap: forgetting to exclude comment lines
      testcase: "all",
      pass: false,
      input: `cut -d: -f1 manifest.txt > crew-names.txt`,
    },
    {
      // Trap: unanchored grep -v '#' drops Unit #7 and Clone #42
      testcase: "all",
      pass: false,
      input: `grep -v '#' manifest.txt | cut -d: -f1 > crew-names.txt`,
    },
    {
      // Trap: splitting on spaces truncates multi-word crew names
      testcase: "all",
      pass: false,
      input: `grep -v '^#' manifest.txt | awk -F: '{ print $1 }' | cut -d' ' -f1 > crew-names.txt`,
    },
  ],
}

export default config
