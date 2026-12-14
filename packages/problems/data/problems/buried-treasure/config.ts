import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "buried-treasure"

const config: ProblemConfig = {
  id: 68,
  slug: SLUG,
  title: "Buried Treasure",
  description: `Somewhere in Captain Shellbeard's horribly nested map lies gold. Lots of it. Probably. 🏴‍☠️`,
  difficulty: "medium",
  tags: ["json"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `jq '[.. | objects | .gold | numbers] | add // 0' map.json > total-gold.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `jq '[paths(numbers) as $p | select($p[-1] == "gold") | getpath($p)] | add // 0' /home/map.json > /home/total-gold.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `jq -n --stream 'inputs | select(length == 2 and .[0][-1] == "gold") | .[1] | numbers' map.json | awk '{ sum += $1 } END { print sum + 0 }' > total-gold.txt`,
    },
    {
      // Trap: grep on raw JSON gets fooled by spaces before colons and parrot decoys
      testcase: "all",
      pass: false,
      input: `grep -o '"gold": *[0-9]*' map.json | grep -o '[0-9]*$' | awk '{ sum += $1 } END { print sum + 0 }' > total-gold.txt`,
    },
    {
      // Trap: broad regex grep counts parrot_says string and decoy key with escaped quote
      testcase: "all",
      pass: false,
      input: `grep -oE '"gold"[[:space:]]*:[[:space:]]*-?[0-9]+' map.json | grep -oE '[0-9]+$' | awk '{ sum += $1 } END { print sum + 0 }' > total-gold.txt`,
    },
    {
      // Trap: omitting `numbers` fails when .gold is a string, object, or array
      testcase: "all",
      pass: false,
      input: `jq '[.. | objects | .gold] | add' map.json > total-gold.txt`,
    },
  ],
}

export default config
