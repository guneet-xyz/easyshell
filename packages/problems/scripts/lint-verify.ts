import { readdir, readFile, stat } from "fs/promises"
import { resolve } from "path"
import { pathToFileURL } from "url"
import { $ } from "execa"

import { getProblemInfo, getProblems } from "@easyshell/problems"
import { PROBLEMS_DIR } from "@easyshell/utils/build"

const KVM_RUNTIMES = new Set(["linux-systemd", "k8s-cluster"])

/** Matches YAML container/pod-spec `image: <ref>` lines (ignoring Helm `image:` map headers). */
const POD_IMAGE_LINE_RE = /^\s*(?:-\s+)?image:\s*\S+/m
const PULL_POLICY_NEVER_RE = /\bimagePullPolicy:\s*["']?Never["']?/
const HELM_PULL_POLICY_NEVER_RE = /\bpullPolicy:\s*["']?Never["']?/
const HELM_TEMPLATE_PULL_POLICY_RE = /\bimagePullPolicy:\s*\{\{/
const DISALLOWED_PULL_POLICY_RE =
  /\b(?:imagePullPolicy|pullPolicy):\s*["']?(?:Always|IfNotPresent)["']?/

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

async function collectK8sManifestFiles(
  problemDir: string,
): Promise<Array<{ label: string; path: string }>> {
  const candidates: Array<{ label: string; path: string }> = [
    { label: "config.ts", path: `${problemDir}/config.ts` },
    { label: "setup.sh", path: `${problemDir}/setup.sh` },
  ]

  const testcasesDir = `${problemDir}/testcases`
  try {
    const entries = await readdir(testcasesDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory()) {
        candidates.push({
          label: `testcases/${entry.name}/setup.sh`,
          path: `${testcasesDir}/${entry.name}/setup.sh`,
        })
      }
    }
  } catch {
    // Problem has no testcases directory.
  }

  const existing: Array<{ label: string; path: string }> = []
  for (const candidate of candidates) {
    if (await fileExists(candidate.path)) {
      existing.push(candidate)
    }
  }
  return existing
}

/**
 * Statically validates a single problem's `verify.sh` and (for `k8s-cluster`)
 * airgapped manifest image pull policies. Returns an array of error messages
 * (empty when valid).
 */
export async function lintVerifyProblem(slug: string): Promise<Array<string>> {
  const errors: Array<string> = []
  const problemDir = `${PROBLEMS_DIR}/${slug}`
  const verifyPath = `${problemDir}/verify.sh`
  const info = await getProblemInfo(slug)

  const hasVerify = await fileExists(verifyPath)
  const usesAdminSockOnly =
    info.sidecar?.verify_via_admin_sock === true ||
    info.testcases.some((tc) => tc.sidecar?.verify_via_admin_sock === true)

  if (info.grading_mode === "live_verify" && !usesAdminSockOnly && !hasVerify) {
    errors.push(`[${slug}] grading_mode="live_verify" requires verify.sh`)
  }

  if (hasVerify) {
    const syntax = await $({
      reject: false,
      timeout: 10_000,
    })`sh -n ${verifyPath}`
    if (syntax.exitCode !== 0) {
      const detail =
        (syntax.stderr || syntax.stdout).trim() || `exit ${syntax.exitCode}`
      errors.push(`[${slug}] verify.sh POSIX syntax check failed: ${detail}`)
    }

    const content = await readFile(verifyPath, "utf8")

    if (KVM_RUNTIMES.has(info.runtime)) {
      if (!/\bjson_escape\b/.test(content)) {
        errors.push(
          `[${slug}] ${info.runtime} verify.sh must define/use json_escape()`,
        )
      }
      if (!content.includes("/.easyshell-ro/busybox")) {
        errors.push(
          `[${slug}] ${info.runtime} verify.sh must use trusted /.easyshell-ro/busybox`,
        )
      }
    }

    if (info.runtime === "k8s-cluster") {
      if (!/\bexport\s+KUBECONFIG=/.test(content)) {
        errors.push(
          `[${slug}] k8s-cluster verify.sh must export KUBECONFIG=/etc/rancher/k3s/k3s.yaml`,
        )
      }
    }
  }

  if (info.runtime === "k8s-cluster") {
    const manifestFiles = await collectK8sManifestFiles(problemDir)
    for (const file of manifestFiles) {
      const text = await readFile(file.path, "utf8")
      if (DISALLOWED_PULL_POLICY_RE.test(text)) {
        errors.push(
          `[${slug}] ${file.label} must not set Always/IfNotPresent pull policy in airgapped k8s-cluster`,
        )
      }
      if (POD_IMAGE_LINE_RE.test(text)) {
        const hasDirectNever = PULL_POLICY_NEVER_RE.test(text)
        const hasHelmNever =
          HELM_PULL_POLICY_NEVER_RE.test(text) &&
          HELM_TEMPLATE_PULL_POLICY_RE.test(text)
        if (!hasDirectNever && !hasHelmNever) {
          errors.push(
            `[${slug}] ${file.label} references container image(s) without imagePullPolicy: Never`,
          )
        }
      }
    }
  }

  return errors
}

export type LintVerifySummary = {
  checkedProblems: number
  checkedVerifiers: number
  errors: Array<string>
}

/**
 * Runs static verifier checks across all (or selected) problems with bounded
 * concurrency so `test base` and `lint:verify` complete in <1 second.
 */
export async function lintAllVerifyScripts(
  slugs?: Array<string>,
): Promise<LintVerifySummary> {
  const targets = slugs && slugs.length > 0 ? slugs : await getProblems()
  const errors: Array<string> = []
  let checkedVerifiers = 0

  const CONCURRENCY = 16
  for (let i = 0; i < targets.length; i += CONCURRENCY) {
    const batch = targets.slice(i, i + CONCURRENCY)
    const results = await Promise.all(
      batch.map(async (slug) => {
        const hasVerify = await fileExists(`${PROBLEMS_DIR}/${slug}/verify.sh`)
        const problemErrors = await lintVerifyProblem(slug)
        return { hasVerify, problemErrors }
      }),
    )
    for (const res of results) {
      if (res.hasVerify) checkedVerifiers++
      errors.push(...res.problemErrors)
    }
  }

  return {
    checkedProblems: targets.length,
    checkedVerifiers,
    errors,
  }
}

async function main() {
  const args = process.argv.slice(2)
  const startedAt = Date.now()
  const summary = await lintAllVerifyScripts(args.length > 0 ? args : undefined)
  const elapsedMs = Date.now() - startedAt

  if (summary.errors.length > 0) {
    for (const err of summary.errors) {
      console.error(err)
    }
    console.error(
      `lint-verify failed: ${summary.errors.length} error(s) across ${summary.checkedProblems} problem(s) (${summary.checkedVerifiers} verify.sh scripts) in ${elapsedMs}ms.`,
    )
    process.exit(1)
  }

  console.log(
    `lint-verify passed: ${summary.checkedProblems} problem(s) (${summary.checkedVerifiers} verify.sh scripts) checked in ${elapsedMs}ms.`,
  )
}

function isDirectExecution(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  return import.meta.url === pathToFileURL(resolve(entry)).href
}

if (isDirectExecution()) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
