import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "try-try-again"

const ERRORS = [
  "Your fortune: a 503 is in your future.\n",
  "Your fortune: you will try again. And again.\n",
  "Your fortune: patience is a virtue. Also, this is an error.\n",
]

const FORTUNE = `Your fortune: Melon Usk will follow you back. Run.
(Persistence pays off, unlike the free tier.)
`

const config: ProblemConfig = {
  id: 82,
  slug: SLUG,
  title: "Try, Try Again",
  description: `The fortune server is having a bad day. Keep asking nicely until it answers. 🔁`,
  difficulty: "medium",
  tags: ["http", "scripting"],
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
          JSON.stringify({ failures: 3, errors: ERRORS, fortune: FORTUNE }),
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
      input: `until out=$(curl -sf http://localhost:4000/fortune); do :; done
printf '%s\\n' "$out" > /home/fortune.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -sf --retry 10 --retry-delay 1 http://localhost:4000/fortune > fortune.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `while true; do
  code=$(curl -s -o /tmp/body.txt -w '%{http_code}' localhost:4000/fortune)
  [ "$code" = 200 ] && break
done
cp /tmp/body.txt /home/fortune.txt`,
    },
    {
      // Trap: single request without retrying saves the first 503 error body
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/fortune > fortune.txt`,
    },
    {
      // Trap: --retry without -f leaks 503 bodies into stdout
      testcase: "all",
      pass: false,
      input: `curl -s --retry 10 --retry-delay 1 http://localhost:4000/fortune > fortune.txt`,
    },
    {
      // Trap: grepping for "fortune" in the body gets fooled by decoy 503 error text
      testcase: "all",
      pass: false,
      input: `until out=$(curl -s http://localhost:4000/fortune | grep 'fortune'); do :; done
printf '%s\\n' "$out" > fortune.txt`,
    },
  ],
}

export default config
