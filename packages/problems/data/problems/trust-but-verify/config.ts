import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "trust-but-verify"

const config: ProblemConfig = {
  id: 87,
  slug: SLUG,
  title: "Trust but Verify",
  description: `You downloaded everything from a sketchy mirror. Which files were tampered with? 🧪`,
  difficulty: "medium",
  tags: ["security", "files"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `cd downloads && sha256sum -c SHA256SUMS 2>/dev/null | grep ': FAILED$' | sed 's/: FAILED$//' | sort > /home/tampered.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cd downloads && sha256sum -c SHA256SUMS 2>/dev/null | sed -n 's/: FAILED$//p' | sort > /home/tampered.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cd downloads
while read -r sum name; do
  [ "$(sha256sum "$name" | cut -d' ' -f1)" = "$sum" ] || echo "$name"
done < SHA256SUMS | sort > /home/tampered.txt`,
    },
    {
      // Trap: unanchored grep FAILED falsely flags valid file FAILED-experiments.txt!
      testcase: "all",
      pass: false,
      input: `cd downloads && sha256sum -c SHA256SUMS 2>/dev/null | grep FAILED | cut -d: -f1 | sort > /home/tampered.txt`,
    },
    {
      // Trap: hashing * includes unlisted decoys (free-ram.exe, claim-your-prize.txt) and SHA256SUMS itself
      testcase: "all",
      pass: false,
      input: `cd downloads && sha256sum * | grep -vxFf SHA256SUMS | cut -c67- | sort > /home/tampered.txt`,
    },
    {
      // Trap: forgets to sort (SHA256SUMS lists tampered files out of order: themes.txt, install.sh, changelog.txt)
      testcase: "all",
      pass: false,
      input: `cd downloads && sha256sum -c SHA256SUMS 2>/dev/null | sed -n 's/: FAILED$//p' > /home/tampered.txt`,
    },
    {
      // Trap: leaves ': FAILED' suffix on each line
      testcase: "all",
      pass: false,
      input: `cd downloads && sha256sum -c SHA256SUMS 2>/dev/null | grep ': FAILED$' | sort > /home/tampered.txt`,
    },
  ],
}

export default config
