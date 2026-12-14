import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "layer-cake"

const config: ProblemConfig = {
  id: 89,
  slug: SLUG,
  title: "Layer Cake",
  description: `Your spy friend encrypted the message in seven layers. Peel them all. 🎂`,
  difficulty: "hard",
  tags: ["encoding", "scripting"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `cp message.txt /tmp/cake
tac recipe.txt | while IFS= read -r step; do
  case "$step" in
    base64) base64 -d /tmp/cake > /tmp/layer ;;
    rev) rev /tmp/cake > /tmp/layer ;;
    rot13) tr 'A-Za-z' 'N-ZA-Mn-za-m' < /tmp/cake > /tmp/layer ;;
    hex) xxd -r -p /tmp/cake > /tmp/layer ;;
  esac
  mv /tmp/layer /tmp/cake
done
cp /tmp/cake decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cmd="cat message.txt"
for step in $(tac recipe.txt); do
  case "$step" in
    base64) cmd="$cmd | base64 -d" ;;
    rev) cmd="$cmd | rev" ;;
    rot13) cmd="$cmd | tr A-Za-z N-ZA-Mn-za-m" ;;
    hex) cmd="$cmd | xxd -r -p" ;;
  esac
done
eval "$cmd" > /home/decoded.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `text=$(cat message.txt)
for step in $(sed -n '1!G;h;$p' recipe.txt); do
  case "$step" in
    base64) text=$(printf '%s\\n' "$text" | base64 -d) ;;
    rev) text=$(printf '%s\\n' "$text" | rev) ;;
    rot13) text=$(printf '%s\\n' "$text" | tr 'A-Za-z' 'N-ZA-Mn-za-m') ;;
    hex) text=$(printf '%s\\n' "$text" | xxd -r -p) ;;
  esac
done
printf '%s\\n' "$text" > decoded.txt`,
    },
    {
      // Trap: reads recipe.txt top-to-bottom instead of bottom-to-top
      testcase: "all",
      pass: false,
      input: `cp message.txt /tmp/cake
while IFS= read -r step; do
  case "$step" in
    base64) base64 -d /tmp/cake > /tmp/layer 2>/dev/null || true ;;
    rev) rev /tmp/cake > /tmp/layer ;;
    rot13) tr 'A-Za-z' 'N-ZA-Mn-za-m' < /tmp/cake > /tmp/layer ;;
    hex) xxd -r -p /tmp/cake > /tmp/layer ;;
  esac
  mv /tmp/layer /tmp/cake
done < recipe.txt
cp /tmp/cake decoded.txt`,
    },
    {
      // Trap: peels only the outermost base64 layer
      testcase: "all",
      pass: false,
      input: `base64 -d message.txt > decoded.txt`,
    },
  ],
}

export default config
