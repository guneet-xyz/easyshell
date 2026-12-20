export const CONCEPT_SLUGS = [
  "command-substitution",
  "chaining",
  "redirecting-output",
] as const

export type ConceptSlug = (typeof CONCEPT_SLUGS)[number]

export interface ConceptDefinition {
  slug: ConceptSlug
  title: string
  summary: string
  category: string
  relatedTags: ReadonlyArray<string>
  studyGuideSlug: string
  body: string
}

const CONCEPT_LIST: ReadonlyArray<ConceptDefinition> = [
  {
    slug: "command-substitution",
    title: "Command Substitution",
    summary:
      "Capture the standard output of one command and embed it inside another using $(...).",
    category: "Shell Basics",
    relatedTags: ["shell-basics", "scripting", "text-processing", "files"],
    studyGuideSlug: "lfcs-guide-essential-commands",
    body: `## What It Does

Command substitution runs a command in a subshell, captures its **standard output (stdout)**, strips trailing newlines, and substitutes the result directly into the outer command line.

Always prefer the modern \`$(...)\` syntax over legacy backticks (\`\` \`...\` \`\`) — it is clearer to read and supports clean nesting.

## Common Patterns

\`\`\`bash
# Store a command's output in a variable
today=$(date +%F)
echo "Backup date: $today"

# Build dynamic filenames or arguments inline
cp /etc/nginx/nginx.conf "/tmp/nginx-$(date +%F).conf"

# Count matching lines and use the number in a message
errors=$(grep -c "ERROR" /var/log/app.log)
echo "Found $errors errors"
\`\`\`

## Nesting Substitutions

Unlike backticks, \`$(...)\` nests cleanly without awkward backslash escaping:

\`\`\`bash
# Print the parent directory name of a given file path
parent_name=$(basename "$(dirname "/var/log/nginx/access.log")")
echo "$parent_name"
# nginx
\`\`\`

## Key Pitfalls to Watch

- **Always double-quote \`"$(...)"\`** when the output might contain spaces, newlines, or glob characters (\`*\`, \`?\`). Unquoted \`$(...)\` undergoes word splitting and filename expansion.
- **Only stdout is captured.** Standard error (stderr) still prints to the terminal unless you redirect it inside the substitution with \`$(cmd 2>&1)\` or silence it with \`$(cmd 2>/dev/null)\`.
- **Trailing newlines are stripped.** Internal newlines are preserved when quoted, but any trailing \`\\n\` characters are removed automatically.`,
  },
  {
    slug: "chaining",
    title: "Command Chaining",
    summary:
      "Combine commands with &&, ||, ;, and pipes (|) to control execution order, exit codes, and data flow.",
    category: "Shell Basics",
    relatedTags: ["shell-basics", "scripting", "troubleshooting", "operations"],
    studyGuideSlug: "lfcs-guide-essential-commands",
    body: `## Operator Quick Reference

Every Unix command returns an **exit code** (inspectable via \`$?\`): \`0\` means success and any non-zero value (\`1\`–\`255\`) means failure. Chaining operators let you compose commands around exit status or data flow:

- **\`cmd1 && cmd2\`** (AND) — Run \`cmd2\` **only if** \`cmd1\` succeeds (exit code \`0\`).
- **\`cmd1 || cmd2\`** (OR) — Run \`cmd2\` **only if** \`cmd1\` fails (non-zero exit code).
- **\`cmd1 ; cmd2\`** (Sequential) — Run \`cmd2\` unconditionally after \`cmd1\` finishes, regardless of exit status.
- **\`cmd1 | cmd2\`** (Pipe) — Stream \`cmd1\`'s **stdout** directly into \`cmd2\`'s **stdin** concurrently.

## Practical Examples

\`\`\`bash
# Create a directory and enter it only if mkdir succeeds
mkdir -p /tmp/work && cd /tmp/work

# Provide a fallback when a check fails
grep -q "root" /etc/passwd || echo "User not found"

# Validate config before reloading a service
nginx -t && nginx -s reload

# Stream stdout through a pipeline
grep -E "ERROR|WARN" app.log | sort | uniq -c | sort -rn
\`\`\`

## Grouping Commands

Use \`{ ...; }\` to group commands in the **current shell** (mind the spaces and trailing semicolon), or \`( ... )\` to isolate directory/variable changes in a **subshell**:

\`\`\`bash
# Group fallback actions on failure
test -f config.env || { echo "Missing config.env" >&2; exit 1; }

# Run a command in another directory without changing your current cwd
(cd /var/log && ls -lh *.log)
\`\`\`

## Common Pitfall: \`a && b || c\`

\`a && b || c\` is **not** a strict \`if/else\`: if \`a\` succeeds and \`b\` fails, \`c\` will also run. When you need true branching, use \`if ...; then ...; else ...; fi\`.`,
  },
  {
    slug: "redirecting-output",
    title: "Redirecting Output",
    summary:
      "Route stdin (0), stdout (1), and stderr (2) to files, /dev/null, or other streams using >, >>, 2>, 2>&1, and tee.",
    category: "Shell Basics",
    relatedTags: [
      "shell-basics",
      "scripting",
      "logs",
      "files",
      "text-processing",
    ],
    studyGuideSlug: "lfcs-guide-essential-commands",
    body: `## Standard File Descriptors

Every Linux process starts with three standard I/O streams:

- **\`0\` — stdin**: Standard input (keyboard or piped input)
- **\`1\` — stdout**: Standard output (normal command results)
- **\`2\` — stderr**: Standard error (warnings and error messages)

## Redirection Cheat Sheet

\`\`\`bash
# Overwrite a file with stdout (creates or truncates the file)
ls -la > files.txt

# Append stdout to the end of a file
date >> history.log

# Redirect stderr separately from stdout
find /etc -name "*.conf" > found.txt 2> errors.txt

# Silence errors while keeping normal output
find / -name "nginx.conf" 2>/dev/null

# Send BOTH stdout and stderr to the same file (POSIX portable)
./build.sh > build.log 2>&1

# Bash shorthand for redirecting both stdout and stderr
./build.sh &> build.log

# View output in the terminal AND write it to a file at the same time
./run.sh 2>&1 | tee run.log
\`\`\`

## Critical Trap: Order Matters for \`2>&1\`

Redirections are evaluated **left to right**:

\`\`\`bash
# CORRECT: point fd 1 to out.log first, then point fd 2 to fd 1 (out.log)
cmd > out.log 2>&1

# WRONG: points fd 2 to the terminal first, then redirects only fd 1 to out.log
cmd 2>&1 > out.log
\`\`\`

## Never Redirect Into the File You Are Reading

The shell opens and truncates \`>\` target files **before** the command starts:

\`\`\`bash
# WRONG: truncates data.txt to 0 bytes before sort reads it
sort data.txt > data.txt

# SAFE: write to a temporary file, then replace atomically on success
sort data.txt > data.txt.tmp && mv data.txt.tmp data.txt
\`\`\``,
  },
]

const CONCEPT_BY_SLUG: ReadonlyMap<string, ConceptDefinition> = new Map(
  CONCEPT_LIST.map((concept) => [concept.slug, concept]),
)

export function getAllConcepts(): ReadonlyArray<ConceptDefinition> {
  return CONCEPT_LIST
}

export function getConceptBySlug(slug: string): ConceptDefinition | null {
  if (typeof slug !== "string") return null
  return CONCEPT_BY_SLUG.get(slug.trim()) ?? null
}

export function isConceptSlug(slug: string): slug is ConceptSlug {
  return getConceptBySlug(slug) !== null
}

/**
 * Returns concepts relevant to a set of problem tags, ordered by tag overlap.
 * Falls back to all core shell concepts when no tags match so learners always
 * have quick-reference fundamentals available without leaking problem-specific hints.
 */
export function getConceptsForProblem(
  tags: ReadonlyArray<string>,
): ReadonlyArray<ConceptDefinition> {
  if (!Array.isArray(tags) || tags.length === 0) {
    return CONCEPT_LIST
  }

  const tagSet = new Set(tags.map((tag) => tag.toLowerCase()))
  const scored = CONCEPT_LIST.map((concept, index) => ({
    concept,
    index,
    matches: concept.relatedTags.filter((tag) => tagSet.has(tag)).length,
  }))

  const matched = scored.filter((item) => item.matches > 0)
  if (matched.length === 0) {
    return CONCEPT_LIST
  }

  matched.sort((a, b) => b.matches - a.matches || a.index - b.index)
  return matched.map((item) => item.concept)
}

/**
 * Returns quick concept guides relevant to a specific problem workspace.
 * Skips shell-basics concept chips on Kubernetes (`k8s-cluster`) and SRE/CKAD
 * incident labs unless the problem is explicitly tagged with shell basics/scripting.
 */
export function getRelevantConceptsForProblem({
  slug,
  runtime,
  tags,
}: {
  slug: string
  runtime?: string
  tags: ReadonlyArray<string>
}): ReadonlyArray<ConceptDefinition> {
  const normalizedTags = new Set(tags.map((tag) => tag.toLowerCase()))
  const explicitlyShellBasics =
    normalizedTags.has("shell-basics") || normalizedTags.has("scripting")

  if (
    !explicitlyShellBasics &&
    (runtime === "k8s-cluster" ||
      slug.startsWith("ckad-") ||
      slug.startsWith("sre-"))
  ) {
    return []
  }

  if (runtime === "linux-systemd" && !explicitlyShellBasics) {
    const matched = CONCEPT_LIST.filter((concept) =>
      concept.relatedTags.some((tag) => normalizedTags.has(tag)),
    )
    return matched
  }

  return getConceptsForProblem(tags)
}
