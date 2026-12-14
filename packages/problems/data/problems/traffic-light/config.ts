import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "traffic-light"

const config: ProblemConfig = {
  id: 35,
  slug: SLUG,
  title: "Traffic Light",
  description: `The intern wrote the city's traffic light controller and quit. Red means stop. Purple means panic. 🚥`,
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
      input: `while IFS= read -r light; do
  case "$light" in
    red)    echo "STOP" ;;
    yellow) echo "SLOW DOWN" ;;
    green)  echo "GO" ;;
    *)      echo "CALL A MECHANIC" ;;
  esac
done < signals.txt > actions.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `while IFS= read -r c; do
  if [ "$c" = red ]; then
    echo STOP
  elif [ "$c" = yellow ]; then
    echo "SLOW DOWN"
  elif [ "$c" = green ]; then
    echo GO
  else
    echo "CALL A MECHANIC"
  fi
done < /home/signals.txt > /home/actions.txt`,
    },
    {
      // Trap: omitting the *) default branch drops purple, Red, and GREEN
      testcase: "all",
      pass: false,
      input: `while IFS= read -r light; do
  case "$light" in
    red) echo STOP ;;
    yellow) echo 'SLOW DOWN' ;;
    green) echo GO ;;
  esac
done < signals.txt > actions.txt`,
    },
    {
      // Trap: lowercasing input treats Red and GREEN as valid instead of CALL A MECHANIC
      testcase: "all",
      pass: false,
      input: `tr A-Z a-z < signals.txt | while IFS= read -r light; do
  case "$light" in
    red) echo STOP ;;
    yellow) echo 'SLOW DOWN' ;;
    green) echo GO ;;
    *) echo 'CALL A MECHANIC' ;;
  esac
done > actions.txt`,
    },
  ],
}

export default config
