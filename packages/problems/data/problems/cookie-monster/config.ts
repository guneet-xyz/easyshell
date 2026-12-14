import { cp, readFile, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "cookie-monster"
const WELCOME = "Welcome back, Grandma! Your recipe post went viral. Again."

const config: ProblemConfig = {
  id: 78,
  slug: SLUG,
  title: "Cookie Monster",
  description: `The server hands you a cookie when you log in. Don't eat it; you'll need it. 🍪`,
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
        const [username, password] = (
          await readFile(`${testcase_dir}/login.txt`, "utf-8")
        ).split("\n")

        await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
          recursive: true,
        })
        await writeFile(
          `${image_dir}/daemon/data.json`,
          JSON.stringify({ username, password, welcome: WELCOME }),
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
      input: `curl -s -c /tmp/jar.txt --data-urlencode "username=$(sed -n 1p login.txt)" --data-urlencode "password=$(sed -n 2p login.txt)" http://localhost:4000/login > /dev/null
curl -s -b /tmp/jar.txt http://localhost:4000/dashboard | jq -r .welcome > /home/welcome.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `{ read -r user; read -r pass; } < /home/login.txt
cookie=$(curl -s -D - -o /dev/null -F "username=$user" -F "password=$pass" localhost:4000/login | grep -i '^set-cookie:' | cut -d ' ' -f 2 | cut -d ';' -f 1)
curl -s -H "Cookie: $cookie" localhost:4000/dashboard | jq -r .welcome > welcome.txt`,
    },
    {
      // Trap: visiting /dashboard without logging in returns null
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/dashboard | jq -r .welcome > welcome.txt`,
    },
    {
      // Trap: logging in without saving/sending the session cookie
      testcase: "all",
      pass: false,
      input: `curl -s --data-urlencode "username=$(sed -n 1p login.txt)" --data-urlencode "password=$(sed -n 2p login.txt)" http://localhost:4000/login > /dev/null
curl -s http://localhost:4000/dashboard | jq -r .welcome > welcome.txt`,
    },
    {
      // Trap: raw -d without --data-urlencode corrupts password containing &, =, +, %
      testcase: "all",
      pass: false,
      input: `curl -s -c jar.txt -d "username=$(sed -n 1p login.txt)&password=$(sed -n 2p login.txt)" http://localhost:4000/login > /dev/null
curl -s -b jar.txt http://localhost:4000/dashboard | jq -r .welcome > welcome.txt`,
    },
  ],
}

export default config
