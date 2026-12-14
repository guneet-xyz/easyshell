import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "search-party"

type Post = { author: string; content: string }

const POSTS: Array<Post> = [
  {
    author: "The Intern",
    content: "C++ & C# = 100% #fun 🔥 — said the intern",
  },
  { author: "Grandma", content: "Trying out C++ & C# = 100% #fun 🔥 tonight" },
  { author: "Kevin", content: "C++ & C# = 100% #fun 🔥, said nobody ever" },
  { author: "You", content: "C++ & C# = 100% #pain" },
  { author: "The Strokes", content: "C++ & C are both letters to me" },
  { author: "Melon Usk", content: "My C++ class starts on Monday!" },
  { author: "Captain Shellbeard", content: "I only speak C (the sea)." },
]

const config: ProblemConfig = {
  id: 76,
  slug: SLUG,
  title: "Search Party",
  description: `Search for posts full of spaces, ampersands and other things URLs hate. 🔎`,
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
        await writeFile(
          `${image_dir}/daemon/data.json`,
          JSON.stringify({
            posts: POSTS.map((post, index) => ({ id: index + 1, ...post })),
          }),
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
      input: `curl -sG --data-urlencode "q=$(cat query.txt)" http://localhost:4000/search | jq .count > /home/count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `q=$(jq -rR @uri /home/query.txt); curl -s "http://localhost:4000/search?q=$q" | jq .count > count.txt`,
    },
    {
      // Trap: interpolating raw query.txt without URL encoding fails on spaces/&/#/+/%
      testcase: "all",
      pass: false,
      input: `curl -s "http://localhost:4000/search?q=$(cat query.txt)" | jq .count > count.txt`,
    },
    {
      // Trap: only encoding spaces breaks on &, +, #, %
      testcase: "all",
      pass: false,
      input: `curl -s "http://localhost:4000/search?q=$(sed 's/ /%20/g' query.txt)" | jq .count > count.txt`,
    },
  ],
}

export default config
