import { cp, readFile, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "post-it"

const config: ProblemConfig = {
  id: 11,
  slug: SLUG,
  title: "Make a Post Request",
  description: `Good job on fetching the most recent post! Now, let's make a post of our own.`,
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

        let mainGo = await readFile(`${image_dir}/daemon/main.go`, "utf-8")
        mainGo = mainGo.replaceAll("__ID__", "100")
        mainGo = mainGo.replaceAll("__CONTENT__", "I love The Smiths.")
        mainGo = mainGo.replaceAll("__AUTHOR__", "Summer")
        await writeFile(`${image_dir}/daemon/main.go`, mainGo)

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
      input: `curl -s -X POST http://localhost:4000/new-post -H 'Content-Type: application/json' -d '{"content": "Easyshell is a great platform", "author": "Alice"}'`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s http://localhost:4000/new-post -d '{"content":"Easyshell is a great platform","author":"Alice"}'`,
    },
    {
      // Trap: sending GET instead of POST does not create a post
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/new-post`,
    },
    {
      // Trap: empty JSON creates a post with blank content and author
      testcase: "all",
      pass: false,
      input: `curl -s -X POST http://localhost:4000/new-post -d '{}'`,
    },
    {
      // Trap: wrong author or content
      testcase: "all",
      pass: false,
      input: `curl -s -X POST http://localhost:4000/new-post -d '{"content": "hello", "author": "Bob"}'`,
    },
  ],
}

export default config
