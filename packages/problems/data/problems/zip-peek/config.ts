import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "zip-peek"

const config: ProblemConfig = {
  id: 60,
  slug: SLUG,
  title: "Zip Peek",
  description: `The intern swears the database backup is in that zip. Look before you leap. 👀`,
  difficulty: "medium",
  tags: ["archives", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `unzip -Z1 backup.zip | grep -v '/$' | sort > contents.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `unzip -l backup.zip | awk '/^---------/ { n++; next } n == 1 && !/\\/$/ { print substr($0, 31) }' | sort > /home/contents.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `zipinfo -1 backup.zip | grep -v '/$' | LC_ALL=C sort > contents.txt`,
    },
    {
      // Trap: extracts backup.zip and overwrites existing README.txt / .passwords.txt
      testcase: "all",
      pass: false,
      input: `unzip -o -q backup.zip && find . -type f | sed 's|^\\./||' | sort > contents.txt`,
    },
    {
      // Trap: includes directory entries ending with /
      testcase: "all",
      pass: false,
      input: `unzip -Z1 backup.zip | sort > contents.txt`,
    },
    {
      // Trap: unsorted output (backup.zip entries are stored in reverse order)
      testcase: "all",
      pass: false,
      input: `unzip -Z1 backup.zip | grep -v '/$' > contents.txt`,
    },
    {
      // Trap: awk '{ print $4 }' truncates filenames containing spaces
      testcase: "all",
      pass: false,
      input: `unzip -l backup.zip | sed '1,3d' | sed '$d' | sed '$d' | awk '{ print $4 }' | grep -v '/$' | sort > contents.txt`,
    },
    {
      // Trap: filtering $1 > 0 drops 0-byte file dump/.gitkeep
      testcase: "all",
      pass: false,
      input: `unzip -l backup.zip | sed '1,3d' | sed '$d' | sed '$d' | awk '$1 > 0' | cut -c31- | sort > contents.txt`,
    },
  ],
}

export default config
