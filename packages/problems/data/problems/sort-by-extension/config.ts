import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sort-by-extension"

const config: ProblemConfig = {
  id: 49,
  slug: SLUG,
  title: "Sort by Extension",
  description: `Your Downloads folder is a crime scene. Organize the evidence. 🗂️`,
  difficulty: "medium",
  tags: ["files", "scripting"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `cd downloads && for f in * .*; do [ -f "$f" ] || continue; case "$f" in ?*.*) e=\${f##*.};; *) e=misc;; esac; mkdir -p "$e" && mv -- "$f" "$e/"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `find downloads -maxdepth 1 -type f | while IFS= read -r f; do n=\${f##*/}; e=$(printf '%s\\n' "\${n#.}" | grep -o '\\.[^.]*$' | cut -c2-); e=\${e:-misc}; mkdir -p "downloads/$e" && mv -- "$f" "downloads/$e/"; done`,
    },
    {
      // Trap: single # (${f#*.}) strips up to FIRST dot instead of LAST dot (archive.tar.gz -> tar.gz/)
      testcase: "all",
      pass: false,
      input: `cd downloads && for f in * .*; do [ -f "$f" ] || continue; case "$f" in ?*.*) e=\${f#*.};; *) e=misc;; esac; mkdir -p "$e" && mv -- "$f" "$e/"; done`,
    },
    {
      // Trap: * alone ignores hidden files (.DS_Store, .secret-plans.txt)
      testcase: "all",
      pass: false,
      input: `cd downloads && for f in *; do [ -f "$f" ] || continue; case "$f" in ?*.*) e=\${f##*.};; *) e=misc;; esac; mkdir -p "$e" && mv -- "$f" "$e/"; done`,
    },
    {
      // Trap: lowercasing extensions breaks case-sensitive JPG/, PDF/, TXT/ folders
      testcase: "all",
      pass: false,
      input: `cd downloads && for f in * .*; do [ -f "$f" ] || continue; case "$f" in ?*.*) e=$(printf '%s' "\${f##*.}" | tr A-Z a-z);; *) e=misc;; esac; mkdir -p "$e" && mv -- "$f" "$e/"; done`,
    },
    {
      // Trap: omitting -maxdepth 1 moves downloads/photos/beach.jpg out of its existing subdirectory
      testcase: "all",
      pass: false,
      input: `find downloads -type f | while IFS= read -r f; do n=\${f##*/}; case "$n" in ?*.*) e=\${n##*.};; *) e=misc;; esac; mkdir -p "downloads/$e" && mv -- "$f" "downloads/$e/"; done`,
    },
  ],
}

export default config
