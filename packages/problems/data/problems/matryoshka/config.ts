import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "matryoshka"

const peelInPlace = `while [ ! -f secret.txt ]; do
  f=$(ls)
  case "$f" in
    *.tar.gz) tar -xzf "$f" && rm "$f" ;;
    *.tar.bz2) tar -xjf "$f" && rm "$f" ;;
    *.tar.xz) tar -xJf "$f" && rm "$f" ;;
    *.tar) tar -xf "$f" && rm "$f" ;;
    *.zip) unzip -q "$f" && rm "$f" ;;
    *.gz) gunzip "$f" ;;
    *.bz2) bunzip2 "$f" ;;
    *.xz) unxz "$f" ;;
  esac
done`

const config: ProblemConfig = {
  id: 61,
  slug: SLUG,
  title: "Matryoshka",
  description: `Your spy friend wrapped the intel in "a few" layers of security. It's archives all the way down. 🪆`,
  difficulty: "hard",
  tags: ["archives", "scripting"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: peelInPlace,
    },
    {
      testcase: "all",
      pass: true,
      input: `mkdir /tmp/dolls && cp doll.tar.gz /tmp/dolls && cd /tmp/dolls
f=doll.tar.gz
while [ "$f" != secret.txt ]; do
  case "$f" in
    *.tar | *.tar.gz | *.tar.bz2 | *.tar.xz) next=$(tar -tf "$f") && tar -xf "$f" ;;
    *.zip) next=$(unzip -Z1 "$f") && unzip -o -q "$f" ;;
    *.gz) next=\${f%.gz} && gunzip -c "$f" > "$next" ;;
    *.bz2) next=\${f%.bz2} && bunzip2 -c "$f" > "$next" ;;
    *.xz) next=\${f%.xz} && unxz -c "$f" > "$next" ;;
  esac
  f=$next
done
cp "$f" /home/secret.txt`,
    },
    {
      // Trap: only peels 6 layers (fails to reach secret.txt)
      testcase: "all",
      pass: false,
      input: peelInPlace
        .replace("while [ ! -f secret.txt ]", "for i in 1 2 3 4 5 6")
        .replace(/^done$/m, `  [ -f secret.txt ] && break\ndone`),
    },
    {
      // Trap: forgets to handle .xz / .bz2 extensions cleanly
      testcase: "all",
      pass: false,
      input: `tar -xzf doll.tar.gz`,
    },
    {
      // Trap: leaves intermediate archives behind in /home while extracting into /home
      testcase: "all",
      pass: false,
      input: `tar -xzf doll.tar.gz && tar -xjf shred-me.tar.bz2`,
    },
  ],
}

export default config
