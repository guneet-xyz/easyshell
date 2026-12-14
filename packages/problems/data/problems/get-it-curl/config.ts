import { cp, readFile, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "get-it-curl"

const POST_CONTENT = `Don't go there 'cause you'll never return
I know you think of me when you think of her
But then it don't make sense when you're trying hard
To do the right thing but without recompense`

const config: ProblemConfig = {
  id: 10,
  slug: SLUG,
  title: "Get it Curl",
  description: `Dig up the freshest hot take.`,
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
        mainGo = mainGo.replaceAll("__ID__", "69")
        mainGo = mainGo.replaceAll("__CONTENT__", POST_CONTENT)
        mainGo = mainGo.replaceAll("__AUTHOR__", "The Strokes")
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
      input: `curl -s http://localhost:4000/most-recent-post | jq -r .content > /home/post.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s http://localhost:4000/most-recent-post | jq -j .content > post.txt`,
    },
    {
      // Trap: saving raw JSON response instead of extracting .content
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/most-recent-post > post.txt`,
    },
    {
      // Trap: omitting -r keeps JSON quotes and literal \n escapes
      testcase: "all",
      pass: false,
      input: `curl -s http://localhost:4000/most-recent-post | jq .content > post.txt`,
    },
  ],
}

export default config
