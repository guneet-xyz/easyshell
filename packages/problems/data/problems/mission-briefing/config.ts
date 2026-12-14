import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "mission-briefing"

const config: ProblemConfig = {
  id: 31,
  slug: SLUG,
  title: "Mission Briefing",
  description: `This message will self-destruct... right after you load the variables. 🕶️`,
  difficulty: "easy",
  tags: ["shell-basics", "scripting"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `for f in missions/*.env; do . "./$f"; echo "Agent $AGENT, your target is $TARGET. You have until $DEADLINE."; done > briefing.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `for f in /home/missions/*.env; do ( . "$f"; printf 'Agent %s, your target is %s. You have until %s.\\n' "$AGENT" "$TARGET" "$DEADLINE" ); done > /home/briefing.txt`,
    },
    {
      // Trap: forgetting to source the .env files leaves variables empty
      testcase: "all",
      pass: false,
      input: `for f in missions/*.env; do echo "Agent $AGENT, your target is $TARGET. You have until $DEADLINE."; done > briefing.txt`,
    },
    {
      // Trap: naive grep + cut leaves literal quotes around quoted values
      testcase: "all",
      pass: false,
      input: `for f in missions/*.env; do
  AGENT=$(grep '^AGENT=' "$f" | cut -d= -f2)
  TARGET=$(grep '^TARGET=' "$f" | cut -d= -f2)
  DEADLINE=$(grep '^DEADLINE=' "$f" | cut -d= -f2)
  echo "Agent $AGENT, your target is $TARGET. You have until $DEADLINE."
done > briefing.txt`,
    },
    {
      // Trap: running sh "$f" in a subshell discards the variables
      testcase: "all",
      pass: false,
      input: `for f in missions/*.env; do sh "$f"; echo "Agent $AGENT, your target is $TARGET. You have until $DEADLINE."; done > briefing.txt`,
    },
  ],
}

export default config
