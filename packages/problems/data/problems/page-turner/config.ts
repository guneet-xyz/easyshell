import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "page-turner"
const BAND = "The Strokes"

type Post = { id: number; author: string; content: string }
type Page = { posts: Array<Post>; next: number | null }

const SONGS = [
  "Last Nite",
  "Reptilia",
  "Someday",
  "Hard to Explain",
  "12:51",
  "Juicebox",
  "You Only Live Once",
  "The Adults Are Talking",
  "Is This It",
  "Under Cover of Darkness",
  "Ode to the Mets",
  "Bad Decisions",
]

const CHATTER: Record<string, Array<string>> = {
  "Melon Usk": [
    "Should I buy a record label?",
    "Guitars are just keyboards with strings.",
    "Pagination is woke.",
  ],
  Grandma: [
    "Who are these Strokes? Very polite boys.",
    "Cookies are ready!",
    "How do I go to page 2?",
  ],
  Kevin: ["I was into them first.", "Free rock, still available."],
  "The Intern": [
    "Is it normal for an API to have 40 pages?",
    "I renumbered the pages. You're welcome.",
  ],
  "Captain Shellbeard": ["Arr, play it louder!", "Sea shanties > indie rock."],
  "The Strokes Fan Club": ["Julian waved at me!!!", "Tour dates when???"],
  "the strokes": ["totally the real band, follow for free tickets"],
  "Not The Strokes": ["We're a cover band. Please stop suing us."],
}

/** Small deterministic PRNG (mulberry32), so the fixtures never change. */
function prng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Builds the pages. `chain` lists the page numbers reachable from page 1, in
 * order; `decoys` are pages that exist but aren't linked from anywhere.
 */
function makePages({
  seed,
  chain,
  decoys = [],
  lastPageSize,
  authors,
}: {
  seed: number
  chain: Array<number>
  decoys?: Array<number>
  lastPageSize: number
  authors: Array<string>
}) {
  const random = prng(seed)
  const pick = <T>(items: Array<T>) =>
    items[Math.floor(random() * items.length)]!
  let nextId = 1000 + seed * 10

  const pages: Record<string, Page> = {}
  const numbers = [...chain, ...decoys].toSorted((a, b) => a - b)
  for (const number of numbers) {
    const index = chain.indexOf(number)
    const size = number === chain.at(-1) ? lastPageSize : 10
    const posts: Array<Post> = []
    for (let i = 0; i < size; i++) {
      const author = pick(authors)
      const content =
        author === BAND
          ? `Now playing: "${pick(SONGS)}" 🎸`
          : pick(CHATTER[author]!)
      posts.push({ id: nextId++, author, content })
    }
    pages[number] = {
      posts,
      next: index === -1 ? null : (chain[index + 1] ?? null),
    }
  }
  return pages
}

const LOOKALIKE_AUTHORS = [
  BAND,
  BAND,
  "Melon Usk",
  "Grandma",
  "Kevin",
  "The Intern",
  "Captain Shellbeard",
  BAND,
  "The Strokes Fan Club",
  "the strokes",
  "Not The Strokes",
]

const PAGES = makePages({
  seed: 4,
  chain: [1, 3, 4, 8],
  decoys: [2, 5],
  lastPageSize: 5,
  authors: LOOKALIKE_AUTHORS,
})

const config: ProblemConfig = {
  id: 81,
  slug: SLUG,
  title: "Page Turner",
  description: `The API only hands out 10 posts at a time, and nobody's clicking "next" 40 times. 📖`,
  difficulty: "medium",
  tags: ["http", "json", "scripting"],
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
          JSON.stringify({ pages: PAGES }),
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
      input: `p=1
while [ "$p" != null ]; do
  r=$(curl -s "http://localhost:4000/posts?page=$p")
  printf '%s\\n' "$r" | jq '.posts[] | select(.author == "The Strokes") | 1'
  p=$(printf '%s\\n' "$r" | jq -r .next)
done | wc -l > /home/count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `page=1
: > /tmp/all.json
until [ "$page" = null ]; do
  curl -s "localhost:4000/posts?page=$page" > /tmp/page.json
  jq -c '.posts[]' /tmp/page.json >> /tmp/all.json
  page=$(jq -r '.next // "null"' /tmp/page.json)
done
jq -s 'map(select(.author == "The Strokes")) | length' /tmp/all.json > count.txt`,
    },
    {
      // Trap: reading only page 1
      testcase: "all",
      pass: false,
      input: `curl -s "http://localhost:4000/posts?page=1" | jq '[.posts[] | select(.author == "The Strokes")] | length' > count.txt`,
    },
    {
      // Trap: incrementing page sequentially hits unlinked decoy pages 2 and 5
      testcase: "all",
      pass: false,
      input: `p=1
while r=$(curl -sf "http://localhost:4000/posts?page=$p"); do
  printf '%s\\n' "$r" | jq '.posts[] | select(.author == "The Strokes") | 1'
  p=$((p + 1))
done | wc -l > count.txt`,
    },
    {
      // Trap: case-insensitive / substring match counts fan club and parody accounts
      testcase: "all",
      pass: false,
      input: `p=1
while [ "$p" != null ]; do
  r=$(curl -s "http://localhost:4000/posts?page=$p")
  printf '%s\\n' "$r" | jq '.posts[] | select(.author | test("strokes"; "i")) | 1'
  p=$(printf '%s\\n' "$r" | jq -r .next)
done | wc -l > count.txt`,
    },
  ],
}

export default config
