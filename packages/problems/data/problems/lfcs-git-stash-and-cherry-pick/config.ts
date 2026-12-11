import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-git-stash-and-cherry-pick"

const config: ProblemConfig = {
  id: 105,
  slug: SLUG,
  title: "Git Cherry-Pick & Secret Untracking",
  description:
    "Cherry-pick only the security fix commit from hotfix/auth onto release/v2, untrack .env without deleting it from disk, add .env to .gitignore, and commit cleanly.",
  difficulty: "medium",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: [
    "lfcs",
    "git",
    "cherry-pick",
    "gitignore",
    "secrets",
    "essential-commands",
  ],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cd /srv/service-repo
sec_sha=$(git log --format='%H %s' hotfix/auth | awk '/security:/ {print $1; exit}')
git cherry-pick "$sec_sha"
git rm --cached .env
printf '.env\\n' >> .gitignore
git add .gitignore
git commit -m "chore: untrack and ignore .env"`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cd /srv/service-repo
git cherry-pick hotfix/auth~1
git rm --cached .env
echo '.env' >> .gitignore
git add .gitignore
git commit -m "Stop tracking .env"`,
    },
    {
      // Trap: merged entire hotfix/auth branch instead of cherry-picking only the security commit
      testcase: "all",
      pass: false,
      input: `set -e
cd /srv/service-repo
git merge --no-edit hotfix/auth
git rm --cached .env
echo '.env' >> .gitignore
git add .gitignore
git commit -m "Stop tracking .env"`,
    },
    {
      // Trap: used git rm .env without --cached, deleting the local .env file from disk
      testcase: "all",
      pass: false,
      input: `set -e
cd /srv/service-repo
git cherry-pick hotfix/auth~1
git rm .env
echo '.env' >> .gitignore
git add .gitignore
git commit -m "Remove .env"`,
    },
    {
      // Trap: untracked .env but forgot to add .env to .gitignore (leaving working tree dirty)
      testcase: "all",
      pass: false,
      input: `set -e
cd /srv/service-repo
git cherry-pick hotfix/auth~1
git rm --cached .env
git commit -m "Untrack .env"`,
    },
  ],
}

export default config
