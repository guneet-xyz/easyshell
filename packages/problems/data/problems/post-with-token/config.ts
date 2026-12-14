import { cp, readFile, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "post-with-token"

const config: ProblemConfig = {
  id: 12,
  slug: SLUG,
  title: "Make a POST Request using an Auth Token",
  difficulty: "medium",
  description: `Your boss is mad! Do it again and do it right.`,
  tags: ["http", "json"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [
    {
      id: 1,
      public: true,
      daemonSetup: async ({ image_dir, problem_dir, testcase_dir }) => {
        await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
          recursive: true,
        })
        const token = (
          await readFile(`${testcase_dir}/token.txt`, "utf-8")
        ).trim()

        let mainGo = await readFile(`${image_dir}/daemon/main.go`, "utf-8")
        mainGo = mainGo.replaceAll("__ID__", "1234")
        mainGo = mainGo.replaceAll("__CONTENT__", "Chicken Jockey!")
        mainGo = mainGo.replaceAll("__AUTHOR__", "Jack Black")
        mainGo = mainGo.replaceAll("__TOKEN__", token)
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
      input: `curl -s -X POST http://localhost:4000/new-post -H "Authorization: Bearer $(cat token.txt)" -H 'Content-Type: application/json' -d '{"content": "Easyshell is a great platform"}'`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s -XPOST http://localhost:4000/new-post -H "Authorization: Bearer $(cat /home/token.txt)" -d '{"content":"Easyshell is a great platform"}'`,
    },
    {
      // Trap: missing Authorization header returns 401 Unauthorized
      testcase: "all",
      pass: false,
      input: `curl -s -X POST http://localhost:4000/new-post -d '{"content": "Easyshell is a great platform"}'`,
    },
    {
      // Trap: single quotes prevent $(cat token.txt) from expanding
      testcase: "all",
      pass: false,
      input: `curl -s -X POST http://localhost:4000/new-post -H 'Authorization: Bearer $(cat token.txt)' -d '{"content": "Easyshell is a great platform"}'`,
    },
    {
      // Trap: missing Bearer prefix returns 401 Unauthorized
      testcase: "all",
      pass: false,
      input: `curl -s -X POST http://localhost:4000/new-post -H "Authorization: $(cat token.txt)" -d '{"content": "Easyshell is a great platform"}'`,
    },
    {
      // Trap: authenticated request with empty content
      testcase: "all",
      pass: false,
      input: `curl -s -X POST http://localhost:4000/new-post -H "Authorization: Bearer $(cat token.txt)" -d '{}'`,
    },
  ],
}

export default config
