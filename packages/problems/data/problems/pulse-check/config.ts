import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "pulse-check"

const HEALTH_STATUS = 503
const HEALTH_BODY = `<!doctype html>
<html>
  <head><title>Everything is fine</title></head>
  <body>
    <h1>Our SLA promises 200% uptime</h1>
    <p>The hamster is taking a nap after the servers caught fire.</p>
    <p>Internal reference: 500</p>
  </body>
</html>
`

const config: ProblemConfig = {
  id: 74,
  slug: SLUG,
  title: "Pulse Check",
  description: `It's 2 a.m. and the pager is screaming. Is the server alive? Just give me the number. 🩺`,
  difficulty: "easy",
  tags: ["http"],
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
          JSON.stringify({ status: HEALTH_STATUS, body: HEALTH_BODY }),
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
      input: `curl -s -o /dev/null -w '%{http_code}\\n' http://localhost:4000/health > /home/status.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s -o /dev/null -w '%{http_code}' http://localhost:4000/health > status.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -sI http://localhost:4000/health | head -n 1 | cut -d ' ' -f 2 > status.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s -D - -o /dev/null localhost:4000/health | head -n 1 | awk '{ print $2 }' > status.txt`,
    },
    {
      // Trap: saving the HTML response body instead of the HTTP status code
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/health > status.txt`,
    },
    {
      // Trap: grepping 3-digit numbers from the HTML body picks up decoy "200"
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/health | grep -o '[0-9][0-9][0-9]' | head -n 1 > status.txt`,
    },
  ],
}

export default config
