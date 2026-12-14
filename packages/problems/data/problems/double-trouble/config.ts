import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "double-trouble"

const config: ProblemConfig = {
  id: 64,
  slug: SLUG,
  title: "Double Trouble",
  description: `You saved the same frog meme four times. Keep one, free the rest. 🐸`,
  difficulty: "medium",
  tags: ["files", "storage", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `cd memes && md5sum * | sort | awk 'seen[$1]++ { sub(/^[^ ]+  /, ""); print }' | while IFS= read -r f; do rm -- "$f"; done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cd memes
for f in *; do
  for g in *; do
    [ "$g" = "$f" ] && break
    if [ -f "$g" ] && cmp -s "$g" "$f"; then
      rm -- "$f"
      break
    fi
  done
done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `sha256sum memes/* | sort -k 2 | awk '{ hash = substr($0, 1, 64); if (hash in kept) print substr($0, 67); else kept[hash] = 1 }' | while IFS= read -r f; do rm -- "$f"; done`,
    },
    {
      // Trap: guessing duplicates by filename (*copy*, *final*, *(*) destroys real survivors!
      testcase: "all",
      pass: false,
      input: `cd memes && rm -f *copy* *final* *'('*`,
    },
    {
      // Trap: sorting in reverse keeps the lexicographically last filename instead of the first
      testcase: "all",
      pass: false,
      input: `cd memes && md5sum * | sort -r | awk 'seen[$1]++ { sub(/^[^ ]+  /, ""); print }' | while IFS= read -r f; do rm -- "$f"; done`,
    },
    {
      // Trap: awk '{ print $2 }' and unquoted $(...) break on filenames with spaces
      testcase: "all",
      pass: false,
      input: `cd memes && rm $(md5sum * | sort | awk 'seen[$1]++ { print $2 }') 2>/dev/null || true`,
    },
  ],
}

export default config
