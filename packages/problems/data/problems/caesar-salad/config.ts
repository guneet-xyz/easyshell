import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "caesar-salad"

const config: ProblemConfig = {
  id: 88,
  slug: SLUG,
  title: "Caesar Salad",
  description: `A Caesar cipher with an unknown shift. Toss every key until the salad makes sense. 🥗`,
  difficulty: "hard",
  tags: ["encoding", "scripting", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `a=abcdefghijklmnopqrstuvwxyz
A=ABCDEFGHIJKLMNOPQRSTUVWXYZ
for i in $(seq 1 25); do
  l=$(echo "$a" | cut -c$((i+1))-)$(echo "$a" | cut -c1-$i)
  u=$(echo "$A" | cut -c$((i+1))-)$(echo "$A" | cut -c1-$i)
  tr "$a$A" "$l$u" < note.txt > /tmp/try
  if tail -n 1 /tmp/try | grep -q 'CROUTONS!$'; then
    cp /tmp/try decoded.txt
    break
  fi
done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `A=ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ
a=abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz
for k in $(seq 1 25); do
  out=$(tr 'A-Za-z' "\${A:$k:26}\${a:$k:26}" < note.txt)
  case "$(printf '%s\\n' "$out" | tail -n 1)" in
    *CROUTONS!) printf '%s\\n' "$out" > /home/decoded.txt; break ;;
  esac
done`,
    },
    {
      testcase: "all",
      pass: true,
      input: `for k in $(seq 1 25); do
  awk -v k=$k 'BEGIN { u = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"; l = tolower(u) }
  {
    out = ""
    for (i = 1; i <= length($0); i++) {
      c = substr($0, i, 1)
      if (p = index(u, c)) c = substr(u, (p - 1 + k) % 26 + 1, 1)
      else if (p = index(l, c)) c = substr(l, (p - 1 + k) % 26 + 1, 1)
      out = out c
    }
    print out
  }' note.txt > /tmp/try
  if tail -n 1 /tmp/try | grep -q 'CROUTONS!$'; then
    mv /tmp/try decoded.txt
    break
  fi
done`,
    },
    {
      // Trap: hardcoded ROT13 fails because the secret shift is not 13
      testcase: "all",
      pass: false,
      input: `tr 'A-Za-z' 'N-ZA-Mn-za-m' < note.txt > decoded.txt`,
    },
    {
      // Trap: grepping the whole file for CROUTONS matches decoy middle line under wrong shift (shift 20)
      testcase: "all",
      pass: false,
      input: `A=ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ
a=abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz
: > decoded.txt
for k in $(seq 1 25); do
  out=$(tr 'A-Za-z' "\${A:$k:26}\${a:$k:26}" < note.txt)
  if printf '%s\\n' "$out" | grep -q 'CROUTONS!$'; then
    printf '%s\\n' "$out" >> decoded.txt
  fi
done`,
    },
    {
      // Trap: taking the LAST matching whole-file grep picks the decoy shift 20 instead of shift 7
      testcase: "all",
      pass: false,
      input: `A=ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMNOPQRSTUVWXYZ
a=abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz
for k in $(seq 1 25); do
  tr 'A-Za-z' "\${A:$k:26}\${a:$k:26}" < note.txt > /tmp/try
  grep -q 'CROUTONS!$' /tmp/try && cp /tmp/try decoded.txt
done`,
    },
  ],
}

export default config
