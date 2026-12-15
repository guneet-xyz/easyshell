import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "get-it-curl"

async function testcaseConfig({
  id,
  isPublic,
  replace,
}: {
  id: number
  isPublic: boolean
  replace: { id: number; content: string; author: string }
}): Promise<ProblemConfig["testcases"][number]> {
  return {
    id: id,
    public: isPublic,
    expected_stdout: replace.content,
    sidecarSetup: async ({ image_dir, problem_dir }) => {
      await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
        recursive: true,
      })
      await writeFile(`${image_dir}/daemon/data.json`, JSON.stringify(replace))

      return `
RUN apk add --no-cache go
COPY daemon /src/daemon
RUN CGO_ENABLED=0 go build -C /src/daemon -ldflags="-s -w" -o /sidecar
`
    },
  }
}

const config: ProblemConfig = {
  id: 10,
  slug: SLUG,
  title: "Get it Curl",
  description: `Dig up the freshest hot take.`,
  difficulty: "medium",
  tags: ["http", "json"],
  sidecar: {
    alias: "api",
    memory_mb: 32,
    cpus: 0.1,
    pids_limit: 64,
    read_only: true,
    verify_via_admin_sock: false,
  },
  testcases: [
    await testcaseConfig({
      id: 1,
      isPublic: true,
      replace: {
        id: 12,
        content: "Just reinvented Twitter. Again.",
        author: "Melon Usk",
      },
    }),
    await testcaseConfig({
      id: 2,
      isPublic: true,
      replace: {
        id: 42,
        content: "Get Excited!",
        author: "Ishigami Senku",
      },
    }),
    await testcaseConfig({
      id: 3,
      isPublic: true,
      replace: {
        id: 69,
        content: `Don't go there 'cause you'll never return
I know you think of me when you think of her
But then it don't make sense when you're trying hard
To do the right thing but without recompense`,
        author: "The Strokes",
      },
    }),
  ],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `curl -s http://api:4000/most-recent-post | jq -j .content`,
    },
    {
      testcase: "all",
      pass: true,
      input: `curl -s http://api:4000/most-recent-post | jq -r .content`,
    },
  ],
}

export default config
