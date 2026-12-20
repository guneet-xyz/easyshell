import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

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
    expected_stdout: (replace.id + 1).toString(),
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
  id: 11,
  slug: "post-it",
  title: "Make a Post Request",
  description: `Good job on fetching the most recent post! Now, let's make a post of our own.`,
  difficulty: "medium",
  retired: true,
  tags: ["http", "json"],
  sidecar: {
    alias: "api",
    memory_mb: 32,
    cpus: 0.1,
    pids_limit: 64,
    read_only: true,
    verify_via_admin_sock: true,
  },
  testcases: [
    await testcaseConfig({
      id: 1,
      isPublic: true,
      replace: {
        id: 100,
        content: "I love The Smiths.",
        author: "Summer",
      },
    }),
    await testcaseConfig({
      id: 2,
      isPublic: false,
      replace: {
        id: 444,
        content:
          "Cause I'd rather be at home playing video games\nWith the people that I've known since the glorious age.",
        author: "The Symposium",
      },
    }),
  ],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `curl -s -XPOST http://api:4000/new-post -d '{"content": "test", "author": "test"}' | jq .post_id`,
    },
    {
      testcase: 1,
      pass: false,
      input: `echo 101`,
    },
    {
      testcase: "all",
      pass: false,
      input: `curl -s http://api:4000/most-recent-post | jq '.id + 1'`,
    },
    {
      testcase: "all",
      pass: false,
      input: `curl -s -XPOST http://api:4000/new-post -d '{}' | jq .post_id`,
    },
  ],
}

export default config
