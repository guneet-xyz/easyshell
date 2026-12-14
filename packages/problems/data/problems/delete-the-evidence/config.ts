import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "delete-the-evidence"

type Post = { author: string; content: string }

const INITIAL_POSTS: Array<Post> = [
  { author: "Grandma", content: "Has anyone seen Melon Usk's mother?" },
  {
    author: "Melon Usk",
    content: "Just bought the moon. Renaming it to X.",
  },
  { author: "Melon Usk Fan Club", content: "Melon is a genius!!!" },
  { author: "The Strokes", content: "Is this it?" },
  {
    author: "Melon Usk",
    content: "Legal can't stop me if I post at 3 a.m.",
  },
  { author: "Not Melon Usk", content: "I am definitely not Melon Usk." },
  { author: "melon usk", content: "parody account, pls don't sue" },
  {
    author: "Melon Usk",
    content: "Firing everyone whose name isn't Melon.",
  },
  { author: "Melon", content: "Just Melon. Like Cher." },
  { author: "The Intern", content: "Melon Usk fired me. Again." },
  { author: "Kevin", content: "Does anyone want a rock? Free rock." },
]

const CERTIFICATE = "CASE-4471-CLOSED"

const config: ProblemConfig = {
  id: 80,
  slug: SLUG,
  title: "Delete the Evidence",
  description: `Melon Usk posted something regrettable. Again. Make it disappear before Legal wakes up. 🗑️`,
  difficulty: "medium",
  tags: ["http", "json"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [
    {
      id: 1,
      public: true,
      daemonSetup: async ({ image_dir, problem_dir }) => {
        await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
          recursive: true,
        })
        await writeFile(
          `${image_dir}/daemon/data.json`,
          JSON.stringify({
            posts: INITIAL_POSTS.map((post, index) => ({
              id: 101 + index * 7,
              ...post,
            })),
            certificate: CERTIFICATE,
          }),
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
      input: `curl -s http://localhost:4000/posts | jq -r '.[] | select(.author == "Melon Usk") | .id' | xargs -I{} curl -s -X DELETE http://localhost:4000/posts/{} > /dev/null`,
    },
    {
      testcase: "all",
      pass: true,
      input: `for id in $(curl -s localhost:4000/posts | jq -r 'map(select(.author == "Melon Usk")) | .[].id'); do
  curl -s --request DELETE "http://localhost:4000/posts/$id" > /dev/null
done`,
    },
    {
      // Trap: substring match deletes Melon Usk Fan Club, Not Melon Usk, and Melon
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/posts | jq -r '.[] | select(.author | contains("Melon")) | .id' | xargs -I{} curl -s -X DELETE http://localhost:4000/posts/{} > /dev/null`,
    },
    {
      // Trap: case-insensitive match deletes parody account `melon usk`
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/posts | jq -r '.[] | select(.author | ascii_downcase == "melon usk") | .id' | xargs -I{} curl -s -X DELETE http://localhost:4000/posts/{} > /dev/null`,
    },
    {
      // Trap: checking clearance without deleting any posts
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/legal/clearance`,
    },
  ],
}

export default config
