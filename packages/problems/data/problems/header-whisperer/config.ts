import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "header-whisperer"

const BODY = `Nothing to see here.
There are definitely no secrets in this response.
Especially not in the headers. Why would you even look there? 👀
`

const CODENAME = "Operation: Midnight Snack"
const HEADERS: Record<string, string> = {
  "X-Powered-By": "Three hamsters in a trench coat",
  "X-Secret-Codename-Old": "Bluebird",
  "X-Not-Secret-Codename": "Seagull",
  "X-Secret-Codename-Backup": "Plan B",
  "X-Secret-Snack": "Grandma's cookies",
}

const config: ProblemConfig = {
  id: 75,
  slug: SLUG,
  title: "Header Whisperer",
  description: `The backend dev is too shy to say it out loud, so the server whispers it in a header. Eavesdrop. 📨`,
  difficulty: "easy",
  tags: ["http", "regex"],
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
          JSON.stringify({ codename: CODENAME, headers: HEADERS, body: BODY }),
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
      input: `curl -s -o /dev/null -w '%header{x-secret-codename}\\n' http://localhost:4000/ > /home/codename.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s -D - -o /dev/null http://localhost:4000/ | grep -i '^x-secret-codename:' | cut -d ' ' -f 2- | tr -d '\\r' > codename.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -sI localhost:4000/ | tr -d '\\r' | sed -n 's/^[Xx]-[Ss]ecret-[Cc]odename: //p' > codename.txt`,
    },
    {
      // Trap: forgetting tr -d '\r' leaves trailing carriage return
      testcase: "all",
      pass: false,
      input: `curl -s -D - -o /dev/null http://localhost:4000/ | grep -i '^x-secret-codename:' | cut -d ' ' -f 2- > codename.txt`,
    },
    {
      // Trap: unanchored grep matches decoy headers and cut -d ':' -f 2 truncates colons
      testcase: "all",
      pass: false,
      input: `curl -sI localhost:4000/ | grep -i 'secret-codename' | cut -d ':' -f 2 | tr -d ' \\r' > codename.txt`,
    },
  ],
}

export default config
