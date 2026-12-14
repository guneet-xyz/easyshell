import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "filter-logs"

const config: ProblemConfig = {
  id: 18,
  slug: SLUG,
  title: "Filter JSON Logs",
  description: `Extract authentication failures from JSON logs.`,
  difficulty: "easy",
  tags: ["json", "logs"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `jq -c 'select(.service == "authentication" and (.level == "warning" or .level == "error"))' services.log > errors.log`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat /home/services.log | jq 'select(.service == "authentication")' | jq 'select(.level == "warning" or .level == "error")' | jq -c . > /home/errors.log`,
    },
    {
      // Trap: missing parentheses around `or` includes errors from non-auth services
      testcase: "all",
      pass: false,
      input: `jq -c 'select(.service == "authentication" and .level == "warning" or .level == "error")' services.log > errors.log`,
    },
    {
      // Trap: omitting -c outputs multi-line pretty-printed JSON instead of NDJSON
      testcase: "all",
      pass: false,
      input: `jq 'select(.service == "authentication" and (.level == "warning" or .level == "error"))' services.log > errors.log`,
    },
    {
      // Trap: forgetting to filter level includes info logs
      testcase: "all",
      pass: false,
      input: `jq -c 'select(.service == "authentication")' services.log > errors.log`,
    },
  ],
}

export default config
