import { cp, readFile, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"
import { testcaseDir } from "@easyshell/utils/build"

const SLUG = "post-with-token"

async function testcaseConfig({
  id,
  isPublic,
  replace,
}: {
  id: number
  isPublic: boolean
  replace: { id: number; content: string; author: string }
}): Promise<ProblemConfig["testcases"][number]> {
  const token = (
    await readFile(`${testcaseDir(SLUG, id)}/token.txt`, "utf-8")
  ).trim()

  return {
    id: id,
    public: isPublic,
    expected_stdout: (replace.id + 1).toString(),
    sidecarSetup: async ({ image_dir, problem_dir }) => {
      await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
        recursive: true,
      })
      await writeFile(
        `${image_dir}/daemon/data.json`,
        JSON.stringify({ ...replace, token }),
      )

      return `
RUN apk add --no-cache go
COPY daemon /src/daemon
RUN CGO_ENABLED=0 go build -C /src/daemon -ldflags="-s -w" -o /sidecar
`
    },
  }
}

const config: ProblemConfig = {
  id: 12,
  slug: SLUG,
  title: "Make a POST Request using an Auth Token",
  difficulty: "medium",
  description: `Your boss is mad! Do it again and do it right.`,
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
        id: 1234,
        content: "Chicken Jockey!",
        author: "Jack Black",
      },
    }),
    await testcaseConfig({
      id: 2,
      isPublic: false,
      replace: {
        id: 2345,
        content: "First we mine, then we craft. Let's Minecraft!",
        author: "Also Jack Black",
      },
    }),
  ],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `curl -s -XPOST http://api:4000/new-post -H "Authorization: Bearer $(cat token.txt)" -d '{"content": "test"}' | jq .post_id`,
    },
    {
      testcase: 1,
      pass: false,
      input: `echo 1235`,
    },
    {
      testcase: "all",
      pass: false,
      input: `curl -s -XPOST http://api:4000/new-post -d '{"content": "test"}' | jq .post_id`,
    },
    {
      testcase: "all",
      pass: false,
      input: `curl -s -XPOST http://api:4000/new-post -H "Authorization: Bearer wrong-token" -d '{"content": "test"}' | jq .post_id`,
    },
    {
      testcase: "all",
      pass: false,
      input: `curl -s -XPOST http://api:4000/new-post -H "Authorization: Bearer $(cat token.txt)" -d '{}' | jq .post_id`,
    },
  ],
}

export default config
