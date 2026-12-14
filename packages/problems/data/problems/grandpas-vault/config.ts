import { cp, readFile, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "grandpas-vault"
const TREASURE = "Taped behind the 1974 family portrait (Kevin's not in it)"

const config: ProblemConfig = {
  id: 77,
  slug: SLUG,
  title: "Grandpa's Vault",
  description: `Grandpa learned web development at 82 and locked the treasure map behind Basic Auth. Bless him. 🔐`,
  difficulty: "easy",
  tags: ["http", "json", "security"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [
    {
      id: 1,
      public: true,
      daemonSetup: async ({ image_dir, problem_dir, testcase_dir }) => {
        const creds = (
          await readFile(`${testcase_dir}/creds.txt`, "utf-8")
        ).replace(/\n$/, "")
        const separator = creds.indexOf(":")
        const username = creds.slice(0, separator)
        const password = creds.slice(separator + 1)

        await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
          recursive: true,
        })
        await writeFile(
          `${image_dir}/daemon/data.json`,
          JSON.stringify({ username, password, treasure: TREASURE }),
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
      input: `curl -s -u "$(cat creds.txt)" http://localhost:4000/vault | jq -r .treasure > /home/treasure.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s -H "Authorization: Basic $(tr -d '\\n' < /home/creds.txt | base64 -w 0)" localhost:4000/vault | jq -r .treasure > treasure.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s --basic --user "$(head -n 1 creds.txt)" localhost:4000/vault | jq -j .treasure > treasure.txt`,
    },
    {
      // Trap: missing Basic auth returns 401 and "treasure": null
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/vault | jq -r .treasure > treasure.txt`,
    },
    {
      // Trap: cut -d : -f 2 truncates password containing a colon
      testcase: "all",
      pass: false,
      input: `curl -s -u "$(cut -d : -f 1 creds.txt):$(cut -d : -f 2 creds.txt)" http://localhost:4000/vault | jq -r .treasure > treasure.txt`,
    },
    {
      // Trap: unquoted $(cat creds.txt) splits username/password on spaces
      testcase: "all",
      pass: false,
      input: `curl -s -u $(cat creds.txt) http://localhost:4000/vault | jq -r .treasure > treasure.txt`,
    },
  ],
}

export default config
