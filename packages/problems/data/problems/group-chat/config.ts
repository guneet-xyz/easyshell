import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "group-chat"

const config: ProblemConfig = {
  id: 66,
  slug: SLUG,
  title: "Group Chat",
  description: `Who's the loudest in the group chat? Everyone says Dave. Dave says it's not Dave. The data doesn't lie. 💬`,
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
      input: `jq 'group_by(.user) | map({(.[0].user): length}) | add // {}' messages.json > counts.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `jq -S 'reduce .[] as $m ({}; .[$m.user] += 1)' /home/messages.json > /home/counts.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `jq -cS 'reduce .[] as $m ({}; .[$m.user] += 1)' messages.json > counts.json`,
    },
    {
      // Trap: unsorted keys (first-seen order instead of alphabetical)
      testcase: "all",
      pass: false,
      input: `jq 'reduce .[] as $m ({}; .[$m.user] += 1)' messages.json > counts.json`,
    },
    {
      // Trap: prints total message count instead of a per-user object
      testcase: "all",
      pass: false,
      input: `jq 'length' messages.json > counts.json`,
    },
    {
      // Trap: merges Dave_Backup into Dave
      testcase: "all",
      pass: false,
      input: `jq -S 'group_by(.user | split("_")[0]) | map({(.[0].user | split("_")[0]): length}) | add' messages.json > counts.json`,
    },
  ],
}

export default config
