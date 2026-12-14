import { cp, readFile, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "fix-the-typo"
const REVISION_SALT = "jog-is-not-a-job:"

type Post = { id: number; author: string; content: string; revision: number }

const INITIAL_POSTS: Array<Post> = [
  {
    id: 1336,
    author: "Melon Usk",
    content: "Twitter Clone is mine now. Kidding. Unless?",
    revision: 7,
  },
  {
    id: 1337,
    author: "easyshell-user",
    content:
      'Dear boss,\nI wrote "jog". I have always written "jog" 😎\tSaved to C:\\Users\\me\\dreams',
    revision: 1,
  },
  {
    id: 1338,
    author: "Grandma",
    content: "So proud of my grandchild!!! Wizard!!!",
    revision: 1,
  },
]

const config: ProblemConfig = {
  id: 79,
  slug: SLUG,
  title: "Fix the Typo",
  description: `You posted a typo. Your boss follows you. Fix it before he wakes up. ✏️`,
  difficulty: "medium",
  tags: ["http", "json"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [
    {
      id: 1,
      public: true,
      daemonSetup: async ({ image_dir, problem_dir, testcase_dir }) => {
        const token = (
          await readFile(`${testcase_dir}/token.txt`, "utf-8")
        ).trim()
        await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
          recursive: true,
        })
        await writeFile(
          `${image_dir}/daemon/data.json`,
          JSON.stringify({ token, salt: REVISION_SALT, posts: INITIAL_POSTS }),
        )

        return `
RUN apk add go
COPY daemon /src/daemon
RUN go build -C /src/daemon -o /daemon && go clean -cache
`
      },
    },
  ],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `jq -c '{content}' fix.json | curl -s -X PUT -H "Authorization: Bearer $(cat token.txt)" -H 'Content-Type: application/json' -d @- "http://localhost:4000/posts/$(jq -r .id fix.json)"`,
    },
    {
      testcase: "all",
      pass: true,
      input: `id=$(jq -r .id /home/fix.json)
jq '{content: .content}' /home/fix.json > /tmp/body.json
curl -s --request PUT --header "Authorization: Bearer $(cat /home/token.txt)" --json @/tmp/body.json "http://localhost:4000/posts/$id"`,
    },
    {
      // Trap: sending POST instead of PUT fails with 405 Method Not Allowed
      testcase: "all",
      pass: false,
      input: `jq -c '{content}' fix.json | curl -s -X POST -H "Authorization: Bearer $(cat token.txt)" -d @- "http://localhost:4000/posts/$(jq -r .id fix.json)"`,
    },
    {
      // Trap: missing bearer token fails with 401 Unauthorized
      testcase: "all",
      pass: false,
      input: `jq -c '{content}' fix.json | curl -s -X PUT -d @- "http://localhost:4000/posts/$(jq -r .id fix.json)"`,
    },
    {
      // Trap: hand-building JSON in double quotes breaks on quotes, newlines, tabs, and backslashes
      testcase: "all",
      pass: false,
      input: `curl -s -X PUT -H "Authorization: Bearer $(cat token.txt)" -d "{\\"content\\": \\"$(jq -r .content fix.json)\\"}" "http://localhost:4000/posts/$(jq -r .id fix.json)"`,
    },
  ],
}

export default config
