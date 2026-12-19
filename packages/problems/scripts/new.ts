import { chmod, mkdir, stat, writeFile } from "fs/promises"

import { getProblemInfo, getProblems } from "@easyshell/problems"
import type { GradingMode } from "@easyshell/problems/schema"
import { PROBLEMS_DIR, WIKI_DIR } from "@easyshell/utils/build"

const SCAFFOLD_RUNTIMES = [
  "alpine-shell",
  "linux-container",
  "linux-systemd",
  "k8s-cluster",
] as const

type ScaffoldRuntime = (typeof SCAFFOLD_RUNTIMES)[number]
type Difficulty = "easy" | "medium" | "hard"

const VALID_GRADING_MODES: ReadonlyArray<GradingMode> = [
  "script",
  "live_verify",
]
const VALID_DIFFICULTIES: ReadonlyArray<Difficulty> = ["easy", "medium", "hard"]

const HELP_TEXT = `Usage:
  pnpm --filter @easyshell/problems run new <slug> [options]

Options:
  --runtime <runtime>       Target runtime: alpine-shell (default), linux-container, linux-systemd, k8s-cluster
  --grading <mode>          Grading mode: script | live_verify
                            (defaults to "script" for alpine-shell, "live_verify" for all other runtimes)
  --title <title>           Human-readable problem title (defaults to Title Cased slug)
  --difficulty <level>      easy (default) | medium | hard
  -h, --help                Show this help message

Examples:
  pnpm --filter @easyshell/problems run new count-csv-rows
  pnpm --filter @easyshell/problems run new lfcs-disk-quota --runtime linux-container
  pnpm --filter @easyshell/problems run new systemd-watchdog-fix --runtime linux-systemd --difficulty medium
  pnpm --filter @easyshell/problems run new ckad-ingress-tls --runtime k8s-cluster --grading live_verify
`

type CliOptions = {
  slug: string
  runtime: ScaffoldRuntime
  grading: GradingMode
  title: string
  difficulty: Difficulty
}

function toTitleCase(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
}

function parseArgs(argv: Array<string>): CliOptions | null {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(HELP_TEXT)
    return null
  }

  let slug: string | undefined
  let runtime: ScaffoldRuntime = "alpine-shell"
  let grading: GradingMode | undefined
  let title: string | undefined
  let difficulty: Difficulty = "easy"

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg || arg === "--") continue

    const readValue = (flag: string): string => {
      const next = argv[++i]
      if (!next || next.startsWith("-")) {
        throw new Error(`${flag} requires a value`)
      }
      return next
    }

    if (arg === "--runtime") {
      const value = readValue(arg)
      if (!SCAFFOLD_RUNTIMES.includes(value as ScaffoldRuntime)) {
        throw new Error(
          `Invalid --runtime "${value}". Expected one of: ${SCAFFOLD_RUNTIMES.join(", ")}`,
        )
      }
      runtime = value as ScaffoldRuntime
    } else if (arg.startsWith("--runtime=")) {
      const value = arg.slice("--runtime=".length)
      if (!SCAFFOLD_RUNTIMES.includes(value as ScaffoldRuntime)) {
        throw new Error(
          `Invalid --runtime "${value}". Expected one of: ${SCAFFOLD_RUNTIMES.join(", ")}`,
        )
      }
      runtime = value as ScaffoldRuntime
    } else if (arg === "--grading") {
      const value = readValue(arg)
      if (!VALID_GRADING_MODES.includes(value as GradingMode)) {
        throw new Error(
          `Invalid --grading "${value}". Expected one of: ${VALID_GRADING_MODES.join(", ")}`,
        )
      }
      grading = value as GradingMode
    } else if (arg.startsWith("--grading=")) {
      const value = arg.slice("--grading=".length)
      if (!VALID_GRADING_MODES.includes(value as GradingMode)) {
        throw new Error(
          `Invalid --grading "${value}". Expected one of: ${VALID_GRADING_MODES.join(", ")}`,
        )
      }
      grading = value as GradingMode
    } else if (arg === "--title") {
      title = readValue(arg).trim()
    } else if (arg.startsWith("--title=")) {
      title = arg.slice("--title=".length).trim()
    } else if (arg === "--difficulty") {
      const value = readValue(arg)
      if (!VALID_DIFFICULTIES.includes(value as Difficulty)) {
        throw new Error(
          `Invalid --difficulty "${value}". Expected one of: ${VALID_DIFFICULTIES.join(", ")}`,
        )
      }
      difficulty = value as Difficulty
    } else if (arg.startsWith("--difficulty=")) {
      const value = arg.slice("--difficulty=".length)
      if (!VALID_DIFFICULTIES.includes(value as Difficulty)) {
        throw new Error(
          `Invalid --difficulty "${value}". Expected one of: ${VALID_DIFFICULTIES.join(", ")}`,
        )
      }
      difficulty = value as Difficulty
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}\n\n${HELP_TEXT}`)
    } else if (!slug) {
      slug = arg
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`)
    }
  }

  if (!slug) {
    throw new Error(`Provide a problem slug.\n\n${HELP_TEXT}`)
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug)) {
    throw new Error(
      `Invalid slug "${slug}". Use lowercase letters, digits, and interior hyphens only.`,
    )
  }

  const resolvedGrading: GradingMode =
    grading ?? (runtime === "alpine-shell" ? "script" : "live_verify")

  return {
    slug,
    runtime,
    grading: resolvedGrading,
    title: title && title.length > 0 ? title : toTitleCase(slug),
    difficulty,
  }
}

function buildConfigTemplate(opts: CliOptions, id: number): string {
  const runtimeDefaults: Record<
    ScaffoldRuntime,
    {
      tags: Array<string>
      resourceLimitsBlock: string
      testPassInput: string
      testFailInput: string
      description: string
    }
  > = {
    "alpine-shell": {
      tags: ["shell-basics"],
      resourceLimitsBlock: "",
      testPassInput: `echo "Hello, World!"`,
      testFailInput: `echo "wrong"`,
      description: "TODO: concise one-sentence catalog summary.",
    },
    "linux-container": {
      tags: ["lfcs", "operations"],
      resourceLimitsBlock: `  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
`,
      testPassInput: `set -e\n# TODO: add passing solution commands`,
      testFailInput: `set -e\n# TODO: add plausible failing trap`,
      description: "TODO: concise one-sentence catalog summary.",
    },
    "linux-systemd": {
      tags: ["services", "operations"],
      resourceLimitsBlock: `  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
`,
      testPassInput: `set -e\n# TODO: add passing systemd VM solution commands`,
      testFailInput: `set -e\n# TODO: add plausible failing trap`,
      description: "TODO: concise one-sentence catalog summary.",
    },
    "k8s-cluster": {
      tags: ["ckad", "kubernetes", "operations"],
      resourceLimitsBlock: `  resource_limits: {
    memory_mb: 768,
    cpus: 2,
    network_mode: "none",
    timeout_ms: 90_000,
  },
`,
      testPassInput: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
# TODO: add passing airgapped Kubernetes solution (always use imagePullPolicy: Never)`,
      testFailInput: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
# TODO: add plausible failing trap`,
      description: "TODO: concise one-sentence catalog summary.",
    },
  }

  const defaults = runtimeDefaults[opts.runtime]
  const tagsLiteral = JSON.stringify(defaults.tags)

  if (opts.grading === "script") {
    return `import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "${opts.slug}"

const config: ProblemConfig = {
  id: ${id},
  slug: SLUG,
  title: ${JSON.stringify(opts.title)},
  description: "${defaults.description}",
  difficulty: "${opts.difficulty}",
  runtime: "${opts.runtime}",
  terminal_mode: "pty",
  grading_mode: "script",
${defaults.resourceLimitsBlock}  tags: ${tagsLiteral},
  testcases: [
    {
      id: 1,
      public: true,
      expected_stdout: "Hello, World!\\n",
    },
  ],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: \`${defaults.testPassInput}\`,
    },
    {
      // Trap: plausible wrong solution
      testcase: "all",
      pass: false,
      input: \`${defaults.testFailInput}\`,
    },
  ],
}

export default config
`
  }

  return `import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "${opts.slug}"

const config: ProblemConfig = {
  id: ${id},
  slug: SLUG,
  title: ${JSON.stringify(opts.title)},
  description: "${defaults.description}",
  difficulty: "${opts.difficulty}",
  runtime: "${opts.runtime}",
  terminal_mode: "pty",
  grading_mode: "live_verify",
${defaults.resourceLimitsBlock}  tags: ${tagsLiteral},
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: \`${defaults.testPassInput}\`,
    },
    {
      // Trap: plausible wrong solution
      testcase: "all",
      pass: false,
      input: \`${defaults.testFailInput}\`,
    },
  ],
}

export default config
`
}

function buildPageTemplate(opts: CliOptions): string {
  const envSection =
    opts.runtime === "k8s-cluster"
      ? `
# Environment

- Airgapped cluster with pre-loaded images (\`busybox:1.36\`, \`nginx:1.27-alpine\`, \`alpine:3.21\`): set **\`imagePullPolicy: Never\`** on every container.
`
      : ""

  return `# Problem Statement

TODO: Write 1–2 crisp sentences setting the real-world scenario and concrete goal (target ~80–150 words total; no UI chrome instructions).

# Requirements

- TODO: List exact observable targets (paths, namespaces, labels, ports, permissions, or expected output).
- TODO: State outcomes only — do not embed solution commands or verification checklists.
${envSection}`
}

function buildHintTemplate(level: 1 | 2 | 3): string {
  if (level === 1) {
    return "TODO (Hint 1 — Direction): Name the concept, subsystem, or tool to inspect first without giving away commands.\n"
  }
  if (level === 2) {
    return "TODO (Hint 2 — Targeting): Point to the key flag, file path, spec field, or diagnostic approach.\n"
  }
  return "TODO (Hint 3 — Near-solution): Highlight the concrete pattern or primary gotcha without pasting the entire solution.\n"
}

function buildVerifyTemplate(runtime: ScaffoldRuntime): string {
  const k8sHeader =
    runtime === "k8s-cluster"
      ? `export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
`
      : ""

  return `#!/bin/sh
set -u
${k8sHeader}
if [ -x /.easyshell-ro/busybox ]; then
  _BB="/.easyshell-ro/busybox"
else
  _BB=""
fi

json_escape() {
  if [ -n "$_BB" ]; then
    printf '%s' "$1" \\
      | "$_BB" tr '\\r\\n\\t' '   ' \\
      | "$_BB" tr -d '\\000-\\037\\177' \\
      | "$_BB" cut -c1-240 \\
      | "$_BB" sed -e 's/\\\\/\\\\\\\\/g' -e 's/"/\\\\"/g'
  else
    printf '%s' "$1" \\
      | tr '\\r\\n\\t' '   ' \\
      | tr -d '\\000-\\037\\177' \\
      | cut -c1-240 \\
      | sed -e 's/\\\\/\\\\\\\\/g' -e 's/"/\\\\"/g'
  fi
}

score=0
max_score=100

# Check 1 (50 pts): TODO describe check 1
c1_pass=false
c1_msg="TODO: Check 1 failed."
if false; then
  c1_pass=true
  c1_msg="TODO: Check 1 passed."
  score=$((score + 50))
fi

# Check 2 (50 pts): TODO describe check 2
c2_pass=false
c2_msg="TODO: Check 2 failed."
if false; then
  c2_pass=true
  c2_msg="TODO: Check 2 passed."
  score=$((score + 50))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"TODO check 1","passed":%s,"weight":50,"message":"%s"},{"name":"TODO check 2","passed":%s,"weight":50,"message":"%s"}]}\\n' \\
  "$overall" "$score" "$max_score" \\
  "$c1_pass" "$c1_msg_esc" \\
  "$c2_pass" "$c2_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
`
}

function buildSetupTemplate(runtime: ScaffoldRuntime): string {
  if (runtime === "alpine-shell") {
    return `#!/bin/sh
set -eu
# Optional build-time fixture setup for testcase 1.
`
  }

  if (runtime === "k8s-cluster") {
    return `#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

i=0
while [ "$i" -lt 80 ]; do
  if kubectl get node easyshell-vm -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}' 2>/dev/null | grep -qx 'True'; then
    if kubectl get serviceaccount default -n default >/dev/null 2>&1; then
      break
    fi
  fi
  sleep 0.5
  i=$((i + 1))
done

# TODO: apply initial airgapped lab manifests here (always set imagePullPolicy: Never).
touch /run/easyshell-lab-init.done
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell CKAD Lab Init
After=k3s.service
Wants=k3s.service
Before=easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
TimeoutStartSec=40
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service
`
  }

  return `#!/usr/bin/env bash
set -euo pipefail

# TODO: stage testcase 1 files, services, or broken state inside the image.
`
}

function buildEditorialTemplate(opts: CliOptions): string {
  const codeLang = opts.runtime === "alpine-shell" ? "sh" : "bash"
  return `## Approach

TODO: Explain the core mechanism and why this solution works in 2–3 concise sentences.

## Verified Solution

\`\`\`${codeLang}
# TODO: Paste clean, verified solution commands matching config.ts
\`\`\`

## Step-by-Step Breakdown

- TODO: Break down the key commands, flags, or configuration fields.

## Common Pitfalls

- TODO: List 2–3 common mistakes learners hit and why grading rejects them.
`
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function main() {
  let opts: CliOptions | null
  try {
    opts = parseArgs(process.argv.slice(2))
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
  if (!opts) return

  const problems = await getProblems()
  if (problems.includes(opts.slug)) {
    console.error(`Problem "${opts.slug}" already exists`)
    process.exit(1)
  }

  const existingIds = await Promise.all(
    problems.map(async (p) => (await getProblemInfo(p)).id),
  )
  const id = (existingIds.length > 0 ? Math.max(...existingIds) : 0) + 1

  const problemDir = `${PROBLEMS_DIR}/${opts.slug}`
  const hintsDir = `${problemDir}/hints`
  const testcaseDir = `${problemDir}/testcases/1`
  const editorialPath = `${WIKI_DIR}/pages/${opts.slug}.mdx`

  await mkdir(hintsDir, { recursive: true })
  await mkdir(testcaseDir, { recursive: true })

  await writeFile(
    `${problemDir}/config.ts`,
    buildConfigTemplate(opts, id),
    "utf8",
  )
  await writeFile(`${problemDir}/page.md`, buildPageTemplate(opts), "utf8")
  await writeFile(`${hintsDir}/1.md`, buildHintTemplate(1), "utf8")
  await writeFile(`${hintsDir}/2.md`, buildHintTemplate(2), "utf8")
  await writeFile(`${hintsDir}/3.md`, buildHintTemplate(3), "utf8")

  const setupPath = `${testcaseDir}/setup.sh`
  await writeFile(setupPath, buildSetupTemplate(opts.runtime), "utf8")
  await chmod(setupPath, 0o755)

  const createdFiles = [
    `packages/problems/data/problems/${opts.slug}/config.ts`,
    `packages/problems/data/problems/${opts.slug}/page.md`,
    `packages/problems/data/problems/${opts.slug}/hints/{1,2,3}.md`,
    `packages/problems/data/problems/${opts.slug}/testcases/1/setup.sh`,
  ]

  if (opts.grading === "live_verify") {
    const verifyPath = `${problemDir}/verify.sh`
    await writeFile(verifyPath, buildVerifyTemplate(opts.runtime), "utf8")
    await chmod(verifyPath, 0o755)
    createdFiles.push(`packages/problems/data/problems/${opts.slug}/verify.sh`)
  }

  if (!(await fileExists(editorialPath))) {
    await writeFile(editorialPath, buildEditorialTemplate(opts), "utf8")
    createdFiles.push(`packages/problems/data/wiki/pages/${opts.slug}.mdx`)
  }

  console.log(
    `Created problem #${id}: ${opts.slug} (runtime=${opts.runtime}, grading=${opts.grading}, difficulty=${opts.difficulty})`,
  )
  for (const file of createdFiles) {
    console.log(`  + ${file}`)
  }

  console.log(`
Next — 4-step registration checklist:
  1. Add "${opts.slug}" to a section in packages/problems/data/series.ts
  2. Register the editorial in packages/problems/data/wiki/index.ts (stub written to packages/problems/data/wiki/pages/${opts.slug}.mdx)
  3. Update apps/website/src/lib/tracks.ts (and LFCS_STAGE_B_VM_SLUGS if adding a Stage-B LFCS VM lab; never add Stage-B VM labs to lfcs-labs)
  4. Update problem/wiki counts in README.md, then run: pnpm run check`)
}

await main()
