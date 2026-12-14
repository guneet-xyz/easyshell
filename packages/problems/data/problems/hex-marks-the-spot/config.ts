import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "hex-marks-the-spot"

const config: ProblemConfig = {
  id: 85,
  slug: SLUG,
  title: "Hex Marks the Spot",
  description: `Captain Shellbeard saved his treasure map as hex. Arr, matey. 🗺️`,
  difficulty: "medium",
  tags: ["encoding"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `xxd -r -p map.hex > map.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `tr -d '\\n' < map.hex | sed 's/../\\\\x&/g' | xargs -0 printf '%b' > /home/map.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `printf "$(tr -d '\\n' < map.hex | sed 's/../\\\\x&/g')" > map.txt`,
    },
    {
      // Trap: xxd without -r hex-dumps the hex file itself
      testcase: "all",
      pass: false,
      input: `xxd map.hex > map.txt`,
    },
    {
      // Trap: xxd -r without -p expects formatted offset/ASCII dump and fails on plain hex
      testcase: "all",
      pass: false,
      input: `xxd -r map.hex > map.txt`,
    },
  ],
}

export default config
