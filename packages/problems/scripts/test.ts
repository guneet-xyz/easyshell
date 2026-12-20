import { randomBytes } from "crypto"
import fs from "fs"
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "fs/promises"
import http from "http"
import { resolve } from "path"
import { pathToFileURL } from "url"
import { $ } from "execa"

import { getProblemInfo, getProblems } from "@easyshell/problems"
import {
  problemImageName,
  problemSidecarImageName,
} from "@easyshell/problems/image"
import {
  LiveVerifyResultSchema,
  resolveProblemResourceLimits,
  resolveSidecarSpec,
  type LiveVerifyResult,
  type ParsedProblemConfig,
  type ProblemRuntime,
  type SidecarSpec,
} from "@easyshell/problems/schema"
import { neverThrow, sleep } from "@easyshell/utils"
import { PROBLEMS_DIR, WIKI_DIR } from "@easyshell/utils/build"

// The grading rule the coordinator applies to every submission.
import {
  computePassed,
  type ContainerOutput,
} from "../../../apps/coordinator/src/grading/passed-check"
import { SeriesList } from "../data/series"
import { wiki_pages } from "../data/wiki"
import { env } from "../env"
import {
  assertDirExists,
  assertFileExists,
  RunParallelStuff,
  Task,
} from "./_utils"
import { lintAllVerifyScripts } from "./lint-verify"

type Test = {
  name: string
  dependsOn?: string[]
  callable: () => Promise<string | undefined>
}

type TestTree = {
  tests: Test[]
  children?: Array<TestTree | Test>
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 0) {
    console.error(
      "Provide one or more problem slugs to test. Type 'all' to test all problems. Type 'base' to run base tests.",
    )
    process.exit(1)
  }

  if (process.env.SKIP_SUBMISSION_TESTS) {
    console.info(
      "Skipping submission tests because SKIP_SUBMISSION_TESTS is set.",
    )
  }

  const tests: Array<Test> = await base_tests()

  if (args.length === 1 && args[0] === "base") {
    // do nothing
  } else if (args.length === 1 && args[0] === "all") {
    for (const problem of await getProblems()) {
      tests.push(...(await construct_tests(problem)))
    }
  } else {
    for (const problem of new Set(args)) {
      tests.push(...(await construct_tests(problem)))
    }
  }

  let total = tests.length
  let failed = 0
  let passed = 0

  function test_to_task(test: (typeof tests)[number]): Task {
    return {
      name: test.name,
      callable: async () => {
        const response = await test.callable()
        if (response === undefined) {
          passed++
        } else {
          failed++
          return `${response}`
        }
      },
    }
  }

  const tasks = tests.map(test_to_task)

  const startedAt = new Date()

  await RunParallelStuff({
    tasks,
    parallel_limit: env.PARALLEL_LIMIT,
  })

  const endedAt = new Date()

  console.log(`Total: ${total}, Passed: ${passed}, Failed: ${failed}`)
  console.log(
    `Took ${(endedAt.getTime() - startedAt.getTime()) / 1000} seconds`,
  )

  if (failed > 0) {
    process.exit(1)
  }
}

function TestTreeToTests(tree: TestTree): Array<Test> {
  const final_tests = Array<Test>()

  function traverse(tree: TestTree, dependsOn: string[] = []) {
    const { tests, children } = tree
    for (const test of tests) {
      final_tests.push({
        name: test.name,
        dependsOn,
        callable: test.callable,
      })
    }
    for (const child of children || []) {
      if ("tests" in child)
        traverse(
          child,
          tests.map((test) => test.name),
        )
      else
        final_tests.push({
          name: child.name,
          dependsOn: tests.map((test) => test.name),
          callable: child.callable,
        })
    }
  }

  traverse(tree)
  return final_tests
}

async function base_tests(): Promise<Array<Test>> {
  const tree: TestTree = {
    tests: [],
    children: [
      {
        name: "assert problems dir exists",
        callable: async () => {
          const { error } = await neverThrow(assertDirExists(PROBLEMS_DIR))
          if (error) return error.message
        },
      },
      {
        name: "series",
        callable: async () => {
          if (
            new Set(SeriesList.map((s) => s.slug)).size !== SeriesList.length
          ) {
            return "duplicate series slugs"
          }

          const allProblems = await getProblems()
          const allProblemsSet = new Set(allProblems)
          const retiredProblems = new Set<string>()
          const activeProblems = new Set<string>()

          for (const slug of allProblems) {
            const { error, data } = await neverThrow(getProblemInfo(slug))
            if (error) return error.message
            if (!data) return `no data found for problem ${slug}`
            if (data.retired === true) {
              retiredProblems.add(slug)
            } else {
              activeProblems.add(slug)
            }
          }

          const assignedProblems = new Set<string>()
          for (const series of SeriesList) {
            const seriesProblems = series.sections.map((s) => s.problems).flat()
            if (new Set(seriesProblems).size !== seriesProblems.length) {
              return `(series: ${series.slug}) duplicate problem slugs`
            }

            for (const problemSlug of seriesProblems) {
              if (!allProblemsSet.has(problemSlug))
                return `(series: ${series.slug}) problem slug ${problemSlug} not found`
              if (retiredProblems.has(problemSlug))
                return `(series: ${series.slug}) retired problem slug ${problemSlug} must not appear in series.ts`
              if (assignedProblems.has(problemSlug))
                return `(series: ${series.slug}) problem slug ${problemSlug} appears in multiple series`
              assignedProblems.add(problemSlug)
            }
          }

          const orphaned = Array.from(activeProblems).filter(
            (slug) => !assignedProblems.has(slug),
          )
          if (orphaned.length > 0) {
            return `active problem(s) missing from series.ts: ${orphaned.sort().join(", ")}`
          }
        },
      },
      {
        name: "(unique problem slugs)",
        callable: async () => {
          const problems = await getProblems()
          const problem_slugs = new Set<string>()
          const duplicates = new Set<string>()
          for (const problem of problems) {
            if (problem_slugs.has(problem)) {
              duplicates.add(problem)
            }
            problem_slugs.add(problem)
          }
          if (duplicates.size > 0)
            return `duplicate problem slugs: ${Array.from(duplicates).join(
              ", ",
            )}`
        },
      },
      {
        name: "(unique problem ids)",
        callable: async () => {
          const problems = await getProblems()
          const id_map = new Map<number, Set<string>>()
          for (const problem of problems) {
            const { error, data } = await neverThrow(getProblemInfo(problem))
            if (error) return error.message
            if (!data) return `no data found for problem ${problem}`
            if (id_map.has(data.id)) {
              id_map.get(data.id)!.add(problem)
            } else {
              id_map.set(data.id, new Set([problem]))
            }
          }
          const duplicates = Array.from(id_map.entries()).filter(
            ([_, problems]) => problems.size > 1,
          )
          if (duplicates.length > 0) {
            return `duplicates found: ${duplicates
              .map(
                ([id, problems]) => `${id}: ${Array.from(problems).join(", ")}`,
              )
              .join("; ")}`
          }
        },
      },
      {
        name: "lint verify.sh scripts",
        callable: async () => {
          const summary = await lintAllVerifyScripts()
          if (summary.errors.length > 0) {
            return summary.errors.join("\n")
          }
        },
      },
      {
        tests: [
          {
            name: "assert wiki index.ts exists",
            callable: async () => {
              const { error } = await neverThrow(
                assertFileExists(`${WIKI_DIR}/index.ts`),
              )
              if (error) return error.message
            },
          },
          {
            name: "assert wiki pages exists",
            callable: async () => {
              const { error } = await neverThrow(
                assertDirExists(`${WIKI_DIR}/pages`),
              )
              if (error) return error.message
            },
          },
        ],
        children: wiki_pages.map((page) => ({
          tests: [
            {
              name: `(wiki ${page.slug}) assert valid body`,
              callable: async () => {
                const body_path = `${WIKI_DIR}/pages/${page.slug}.mdx`
                const { error } = await neverThrow(assertFileExists(body_path))
                if (error) return error.message

                const text = await readFile(body_path, { encoding: "utf-8" })
                if (text.trim().length === 0) return "body is empty"
              },
            },
            {
              name: `(wiki ${page.slug}) assert valid title`,
              callable: async () => {
                if (page.title.length === 0) return "title is empty"
              },
            },
            {
              name: `(wiki ${page.slug}) assert valid type`,
              callable: async () => {
                if (page.type === "editorial") {
                  if (!(await getProblems()).includes(page.slug))
                    return "corresponding problem does not exist for editorial"
                }
              },
            },
          ],
        })),
      },
    ],
  }

  return TestTreeToTests(tree)
}

/**
 * Returns true when a problem's runtime requires a real KVM microVM (e.g.
 * Firecracker PID 1 `systemd` or airgapped `k3s` cluster) and therefore cannot
 * execute submission / `live_verify` tests inside a plain Docker container on
 * CI runners.
 */
export function isKvmOnlyRuntime(runtime: ProblemRuntime): boolean {
  return runtime === "linux-systemd" || runtime === "k8s-cluster"
}

const SYSTEMD_IMAGE_CONTRACT_SCRIPT = [
  'test -e /sbin/init || { echo "missing /sbin/init" >&2; exit 1; }',
  'test -d /.easyshell-ro || { echo "missing /.easyshell-ro mountpoint" >&2; exit 1; }',
  'test -f /etc/systemd/system/easyshell-vm-agent.service || { echo "missing easyshell-vm-agent.service" >&2; exit 1; }',
  'test -L /etc/systemd/system/multi-user.target.wants/easyshell-vm-agent.service || { echo "easyshell-vm-agent.service not enabled under multi-user.target.wants" >&2; exit 1; }',
  'test ! -e /verify.sh || { echo "verify.sh must never be copied into the problem image" >&2; exit 1; }',
].join(" && ")

const K8S_IMAGE_CONTRACT_SCRIPT = [
  SYSTEMD_IMAGE_CONTRACT_SCRIPT,
  'test -x /usr/local/bin/k3s || { echo "missing /usr/local/bin/k3s" >&2; exit 1; }',
  'test -x /usr/local/bin/kubectl || { echo "missing /usr/local/bin/kubectl" >&2; exit 1; }',
  'test -x /usr/local/bin/helm || { echo "missing /usr/local/bin/helm" >&2; exit 1; }',
  'test -x /usr/local/bin/kustomize || { echo "missing /usr/local/bin/kustomize" >&2; exit 1; }',
  'test -L /etc/systemd/system/multi-user.target.wants/easyshell-dummy-net.service || { echo "easyshell-dummy-net.service not enabled" >&2; exit 1; }',
  'test -L /etc/systemd/system/multi-user.target.wants/k3s.service || { echo "k3s.service not enabled" >&2; exit 1; }',
  'test -d /var/lib/rancher/k3s/agent/images || { echo "missing airgapped k3s images directory" >&2; exit 1; }',
].join(" && ")

async function _lintVerifyScriptSyntax(
  verifyPath: string,
): Promise<string | undefined> {
  const res = await $({ reject: false, timeout: 10_000 })`sh -n ${verifyPath}`
  if (res.exitCode !== 0) {
    return `verify.sh syntax check failed: ${(res.stderr || res.stdout).trim() || `exit ${res.exitCode}`}`
  }
}

async function _checkSystemdImageContract(
  slug: string,
  testcaseId: number,
  runtime: ProblemRuntime = "linux-systemd",
): Promise<string | undefined> {
  const image = problemImageName(slug, testcaseId)
  const inspect = await $({
    reject: false,
    timeout: 15_000,
  })`docker image inspect ${image}`
  if (inspect.exitCode !== 0) {
    return `expected built image ${image} not found locally: ${(inspect.stderr || inspect.stdout).trim() || `exit ${inspect.exitCode}`}`
  }

  const contractScript =
    runtime === "k8s-cluster"
      ? K8S_IMAGE_CONTRACT_SCRIPT
      : SYSTEMD_IMAGE_CONTRACT_SCRIPT
  const probe = await $({
    reject: false,
    timeout: 30_000,
  })`docker run --rm --pull=never --network none --entrypoint /bin/sh ${image} -c ${contractScript}`
  if (probe.exitCode !== 0) {
    return `${runtime} guest contract check failed for ${image}: ${(probe.stderr || probe.stdout).trim() || `exit ${probe.exitCode}`}`
  }
}

async function construct_tests(slug: string): Promise<Array<Test>> {
  const PROBLEM_DIR = `${PROBLEMS_DIR}/${slug}`

  const tree: TestTree = {
    tests: [
      {
        name: `(${slug}) assert problem dir exists`,
        callable: async () => {
          const { error } = await neverThrow(assertDirExists(PROBLEM_DIR))
          if (error) return error.message
        },
      },
    ],
    children: [
      {
        tests: [
          {
            name: `(${slug}) assert config.ts exists`,
            callable: async () => {
              const { error } = await neverThrow(
                assertFileExists(`${PROBLEM_DIR}/config.ts`),
              )
              if (error) return error.message
            },
          },
          {
            name: `(${slug}) assert page.md exists`,
            callable: async () => {
              const { error } = await neverThrow(
                assertFileExists(`${PROBLEM_DIR}/page.md`),
              )
              if (error) return error.message
            },
          },
        ],
        children: await (async (): Promise<Array<Test>> => {
          const tests: Array<Test> = []

          tests.push({
            name: `(${slug}) import`,
            callable: async () => {
              const { error, data } = await neverThrow(getProblemInfo(slug))
              if (error) return error.message
              if (!data) return "no data found"
            },
          })

          if (!process.env.SKIP_SUBMISSION_TESTS) {
            const problemInfo = await getProblemInfo(slug)

            if (problemInfo.grading_mode === "live_verify") {
              const usesAdminSockOnly =
                problemInfo.sidecar?.verify_via_admin_sock === true ||
                problemInfo.testcases.some(
                  (tc) => tc.sidecar?.verify_via_admin_sock === true,
                )
              if (!usesAdminSockOnly) {
                tests.push({
                  name: `(${slug}) assert verify.sh exists`,
                  callable: async () => {
                    const { error } = await neverThrow(
                      assertFileExists(`${PROBLEM_DIR}/verify.sh`),
                    )
                    if (error) return error.message
                  },
                })
                tests.push({
                  name: `(${slug}) verify.sh syntax (sh -n)`,
                  callable: () =>
                    _lintVerifyScriptSyntax(`${PROBLEM_DIR}/verify.sh`),
                })
              }
            }

            if (isKvmOnlyRuntime(problemInfo.runtime)) {
              console.info(
                `[${slug}] Skipping Docker runtime execution for runtime="${problemInfo.runtime}" (requires KVM Firecracker microVM; running config, verify.sh syntax, and built-image guest contract checks).`,
              )
              for (const tc of problemInfo.testcases) {
                tests.push({
                  name: `(${slug}) ${problemInfo.runtime === "k8s-cluster" ? "k8s" : "systemd"}-image-contract-testcase-${tc.id}`,
                  callable: () =>
                    _checkSystemdImageContract(
                      slug,
                      tc.id,
                      problemInfo.runtime,
                    ),
                })
              }
            } else {
              // Every problem must also reject an empty submission.
              const submissionTests = [
                ...(problemInfo.tests ?? []),
                { testcase: "all" as const, pass: false, input: "" },
              ]

              for (const [
                index,
                { testcase, input, pass },
              ] of submissionTests.entries()) {
                const testcaseIds =
                  testcase === "all"
                    ? problemInfo.testcases.map((t) => t.id)
                    : testcase instanceof Array
                      ? testcase
                      : [testcase]
                for (const testcaseId of testcaseIds) {
                  tests.push({
                    name: `(${slug}) test-${index}-testcase-${testcaseId}`,
                    callable: () =>
                      problemInfo.grading_mode === "live_verify"
                        ? _runLiveVerifyTest(
                            slug,
                            problemInfo,
                            testcaseId,
                            input,
                            pass,
                          )
                        : _runSubmissionTest(slug, testcaseId, input, pass),
                  })
                }
              }
            }
          }

          return tests
        })(),
      },
    ],
  }

  return TestTreeToTests(tree)
}

/** Resource limits the coordinator gives every submission container. */
const SUBMISSION_MEMORY = "64m"
const SUBMISSION_CPUS = "0.1"
/** Twice the runner's limit, so that slow CI machines don't fail tests. */
const SUBMISSION_TIMEOUT_MS = 60_000

async function _readOptionalVerifyScript(
  slug: string,
): Promise<string | undefined> {
  try {
    return await readFile(`${PROBLEMS_DIR}/${slug}/verify.sh`, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined
    }
    throw err
  }
}

async function _waitForBootScriptsDone(containerName: string): Promise<void> {
  const deadline = Date.now() + LIVE_VERIFY_READY_TIMEOUT_MS
  while (true) {
    const res = await $({
      reject: false,
      timeout: LIVE_VERIFY_DAEMON_READY_TIMEOUT_MS,
    })`docker exec ${containerName} sh -c ${"if [ -e /easyshell-problem-boot.sh ] || [ -e /easyshell-testcase-boot.sh ]; then exit 1; fi"}`
    if (res.exitCode === 0) return
    if (!(await defaultIsContainerRunning(containerName))) {
      const logs = await defaultGetContainerLogs(containerName)
      throw new Error(
        `submission container ${containerName} exited before boot completed: ${logs}`,
      )
    }
    if (Date.now() >= deadline) break
    await sleep(LIVE_VERIFY_POLL_INTERVAL_MS)
  }
  throw new Error(
    `submission container ${containerName} boot scripts did not finish within ${LIVE_VERIFY_READY_TIMEOUT_MS}ms`,
  )
}

const SIDECAR_ADMIN_MOUNT_PATH = "/run/easyshell-admin"
const SIDECAR_ADMIN_SOCKET_NAME = "admin.sock"
const SIDECAR_READY_TIMEOUT_MS = 5_000
const SIDECAR_VERIFY_TIMEOUT_MS = 5_000
const SIDECAR_VERIFY_MAX_BYTES = 64 * 1024
// Linux O_PATH (not exported by node:fs); same value on x86_64 and arm64.
const O_PATH = 0o10000000

function _openAdminSocket(socketPath: string): number | null {
  let fd: number
  try {
    fd = fs.openSync(socketPath, O_PATH | fs.constants.O_NOFOLLOW)
  } catch {
    return null
  }
  try {
    if (!fs.fstatSync(fd).isSocket()) {
      fs.closeSync(fd)
      return null
    }
    return fd
  } catch {
    try {
      fs.closeSync(fd)
    } catch {
      // Ignore close error.
    }
    return null
  }
}

function _combineVerifyResults(
  primary: LiveVerifyResult,
  secondary: LiveVerifyResult,
): LiveVerifyResult {
  return {
    passed: primary.passed && secondary.passed,
    score: primary.score + secondary.score,
    max_score: primary.max_score + secondary.max_score,
    checks: [...primary.checks, ...secondary.checks],
  }
}

async function _querySidecarAdminVerify(
  socketPath: string,
): Promise<LiveVerifyResult> {
  return new Promise<LiveVerifyResult>((resolve, reject) => {
    const fd = _openAdminSocket(socketPath)
    if (fd === null) {
      reject(new Error(`sidecar admin socket unavailable at ${socketPath}`))
      return
    }
    let settled = false
    let deadline: NodeJS.Timeout | undefined
    const settle = (err: Error | null, res?: LiveVerifyResult) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      try {
        fs.closeSync(fd)
      } catch {
        // Ignore close error.
      }
      if (err) reject(err)
      else resolve(res!)
    }

    const req = http.request(
      {
        socketPath: `/proc/self/fd/${fd}`,
        host: "localhost",
        path: "/_verify",
        method: "GET",
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = []
        let received = 0
        res.on("data", (chunk: Buffer) => {
          received += chunk.length
          if (received > SIDECAR_VERIFY_MAX_BYTES) {
            req.destroy()
            settle(new Error("sidecar /_verify response exceeded 64 KiB"))
            return
          }
          chunks.push(chunk)
        })
        res.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8")
          const status = res.statusCode ?? 0
          if (status >= 500 || status === 0) {
            settle(new Error(`sidecar /_verify returned HTTP ${status}`))
            return
          }
          const direct = tryParseLiveVerifyJson(body.trim())
          if (!direct) {
            settle(
              new Error(
                `sidecar /_verify returned invalid LiveVerifyResult JSON (HTTP ${status})`,
              ),
            )
            return
          }
          settle(
            null,
            parseLiveVerifyOutput({
              stdout: body,
              stderr: "",
              exitCode: status >= 200 && status < 300 ? 0 : 1,
            }),
          )
        })
        res.on("error", (err) => settle(err))
      },
    )

    deadline = setTimeout(() => {
      req.destroy()
      settle(
        new Error(
          `sidecar /_verify timed out after ${SIDECAR_VERIFY_TIMEOUT_MS}ms`,
        ),
      )
    }, SIDECAR_VERIFY_TIMEOUT_MS)

    req.on("error", (err) => settle(err))
    req.end()
  })
}

async function _waitForSidecarReady(
  sidecarContainerName: string,
  sidecarDir: string,
  spec: SidecarSpec,
): Promise<void> {
  const deadline = Date.now() + SIDECAR_READY_TIMEOUT_MS
  const adminSocketPath = `${sidecarDir}/${SIDECAR_ADMIN_SOCKET_NAME}`
  while (true) {
    if (spec.verify_via_admin_sock) {
      const fd = _openAdminSocket(adminSocketPath)
      if (fd !== null) {
        fs.closeSync(fd)
        return
      }
    } else if (await defaultIsContainerRunning(sidecarContainerName)) {
      return
    }
    if (!(await defaultIsContainerRunning(sidecarContainerName))) {
      const logs = await defaultGetContainerLogs(sidecarContainerName)
      throw new Error(
        `sidecar container ${sidecarContainerName} exited before becoming ready: ${logs}`,
      )
    }
    if (Date.now() >= deadline) break
    await sleep(50)
  }
  throw new Error(
    `sidecar container ${sidecarContainerName} did not become ready within ${SIDECAR_READY_TIMEOUT_MS}ms`,
  )
}

type ActiveSidecarHarness = {
  networkName: string
  sidecarContainerName: string
  sidecarDir: string
  adminSocketPath: string
}

async function _startSidecarHarness(
  containerName: string,
  spec: SidecarSpec,
  timeoutMs: number,
): Promise<ActiveSidecarHarness> {
  const networkName = `easyshell-net-${randomBytes(8).toString("hex")}`
  const sidecarContainerName = `${containerName}-sidecar`
  const sidecarDir = await mkdtemp(`${env.WORKING_DIR}/sidecar-`)
  await chmod(sidecarDir, 0o777)

  let networkCreated = false
  let sidecarStarted = false
  try {
    await $({
      timeout: 15_000,
    })`docker network create --driver bridge --internal --label easyshell.managed=true --label ${`easyshell.owner=${containerName}`} ${networkName}`
    networkCreated = true

    const readOnlyArgs = spec.read_only ? ["--read-only"] : []
    sidecarStarted = true
    await $({
      timeout: timeoutMs,
    })`docker run -d --pull=never --name ${sidecarContainerName} --network ${networkName} --network-alias ${spec.alias} --pids-limit ${String(spec.pids_limit)} --ulimit core=0 -m ${`${spec.memory_mb}m`} --cpus ${String(spec.cpus)} ${readOnlyArgs} --label easyshell.mode=sidecar --label easyshell.managed=true --label ${`easyshell.owner=${containerName}`} -v ${`${sidecarDir}:${SIDECAR_ADMIN_MOUNT_PATH}`} ${spec.image}`

    await _waitForSidecarReady(sidecarContainerName, sidecarDir, spec)

    return {
      networkName,
      sidecarContainerName,
      sidecarDir,
      adminSocketPath: `${sidecarDir}/${SIDECAR_ADMIN_SOCKET_NAME}`,
    }
  } catch (err) {
    if (sidecarStarted) {
      await $({ reject: false })`docker rm --force ${sidecarContainerName}`
    }
    if (networkCreated) {
      await $({ reject: false })`docker network rm ${networkName}`
    }
    await rm(sidecarDir, { recursive: true, force: true })
    throw err
  }
}

/**
 * Runs a submission against the locally available testcase image the way the
 * runner does (see apps/runner/src/routers/jobs.ts), and checks that the
 * coordinator's grading gives the expected result.
 */
async function _runSubmissionTest(
  slug: string,
  testcaseId: number,
  input: string,
  pass: boolean,
): Promise<string | undefined> {
  const problemInfo = await getProblemInfo(slug)
  const testcase = problemInfo.testcases.find((t) => t.id === testcaseId)
  if (!testcase) return `testcase ${testcaseId} not found`

  const verifyScript = await _readOptionalVerifyScript(slug)
  const sidecarConfig = testcase.sidecar ?? problemInfo.sidecar
  const sidecarSpec = sidecarConfig
    ? resolveSidecarSpec(
        sidecarConfig,
        problemSidecarImageName(slug, testcaseId),
      )
    : undefined

  const { error, data } = await neverThrow(
    _runSubmission(
      problemImageName(slug, testcaseId),
      input,
      verifyScript,
      sidecarSpec,
    ),
  )
  if (error) return error.message
  if (!data) return "no output"

  const { output, verifyResult } = data
  const staticPassed =
    output.exit_code >= 0 &&
    output.exit_code !== 137 &&
    computePassed(output, testcase)
  const actualPassed = verifyResult
    ? staticPassed && verifyResult.passed
    : staticPassed

  if (actualPassed !== pass) {
    if (process.env.DEBUG_STDOUT)
      console.debug(`output (${slug}-${testcaseId} stdout): ${output.stdout}`)
    if (process.env.DEBUG_FS)
      console.debug(
        `output (${slug}-${testcaseId} fs): ${JSON.stringify(output.fs)}`,
      )
    return `expected to ${pass ? "pass" : "fail"} with input: ${input}`
  }
}

async function _runSubmission(
  image: string,
  input: string,
  verifyScript?: string,
  sidecarSpec?: SidecarSpec,
): Promise<{ output: ContainerOutput; verifyResult?: LiveVerifyResult }> {
  await mkdir(env.WORKING_DIR, { recursive: true })
  const dir = await mkdtemp(`${env.WORKING_DIR}/test-`)
  const inputPath = `${dir}/input.sh`
  const containerName = `easyshell-test-${randomBytes(8).toString("hex")}`
  let sidecar: ActiveSidecarHarness | undefined
  try {
    await writeFile(inputPath, input)
    await chmod(inputPath, 0o444)

    if (sidecarSpec) {
      sidecar = await _startSidecarHarness(
        containerName,
        sidecarSpec,
        SUBMISSION_TIMEOUT_MS,
      )
    }

    const networkArg = sidecar ? sidecar.networkName : "none"

    // Tests use the image as built or pulled, never a registry copy.
    // Run detached in `-mode hold` with `/input.sh:ro` (zero writable `/output.json`).
    await $({
      timeout: SUBMISSION_TIMEOUT_MS,
    })`docker run -d --pull=never --name ${containerName} --network ${networkArg} --pids-limit 256 --ulimit core=0 -m ${SUBMISSION_MEMORY} --cpus ${SUBMISSION_CPUS} -v ${inputPath}:/input.sh:ro ${image} -mode hold`

    await _waitForBootScriptsDone(containerName)
    await waitForDaemonReady(containerName)

    const execRes = await $({
      timeout: SUBMISSION_TIMEOUT_MS,
      reject: false,
      stripFinalNewline: false,
    })`docker exec -w /home ${containerName} sh /input.sh`
    if (execRes.timedOut) {
      return {
        output: {
          stdout: "",
          stderr: `Timed out after ${SUBMISSION_TIMEOUT_MS / 1000} seconds.`,
          exit_code: -1,
          fs: {},
        },
      }
    }

    const exitCode = execRes.exitCode ?? 1
    const snapRes = await $({
      timeout: SUBMISSION_TIMEOUT_MS,
    })`docker exec ${containerName} /entrypoint -mode snapshot`
    const fsMap = JSON.parse(snapRes.stdout) as Record<string, string>

    let verifyResult: LiveVerifyResult | undefined
    if (verifyScript !== undefined) {
      const verifyRes = await $({
        input: verifyScript,
        timeout: SUBMISSION_TIMEOUT_MS,
        reject: false,
      })`docker exec -i ${containerName} sh -s`
      if (verifyRes.timedOut) {
        verifyResult = {
          passed: false,
          score: 0,
          max_score: 1,
          checks: [
            {
              name: "Verification",
              passed: false,
              message: "Verification timed out.",
            },
          ],
        }
      } else {
        verifyResult = parseLiveVerifyOutput({
          stdout: verifyRes.stdout,
          stderr: verifyRes.stderr,
          exitCode: verifyRes.exitCode ?? 1,
        })
      }
    }

    if (sidecar && sidecarSpec?.verify_via_admin_sock) {
      const adminResult = await _querySidecarAdminVerify(
        sidecar.adminSocketPath,
      )
      verifyResult = verifyResult
        ? _combineVerifyResults(verifyResult, adminResult)
        : adminResult
    }

    return {
      output: {
        stdout: execRes.stdout,
        stderr: execRes.stderr,
        exit_code: exitCode,
        fs: fsMap,
      },
      ...(verifyResult ? { verifyResult } : {}),
    }
  } finally {
    await $({ reject: false })`docker rm --force ${containerName}`
    if (sidecar) {
      await $({
        reject: false,
      })`docker rm --force ${sidecar.sidecarContainerName}`
      await $({ reject: false })`docker network rm ${sidecar.networkName}`
      await rm(sidecar.sidecarDir, { recursive: true, force: true })
    }
    await rm(dir, { recursive: true, force: true })
  }
}

const MAX_FALLBACK_MESSAGE_CHARS = 2_000
const LIVE_VERIFY_READY_TIMEOUT_MS = 10_000
const LIVE_VERIFY_DAEMON_READY_TIMEOUT_MS = 5_000
const LIVE_VERIFY_DAEMON_PORT = 4000
const LIVE_VERIFY_DAEMON_PORT_HEX = LIVE_VERIFY_DAEMON_PORT.toString(16)
  .toUpperCase()
  .padStart(4, "0")
const LIVE_VERIFY_POLL_INTERVAL_MS = 100

/**
 * Shell probe for `/daemon` readiness inside a session container:
 *   - exit 2: container has no executable `/daemon` (no wait needed)
 *   - exit 0: `/daemon` exists and is listening on port 4000
 *   - exit 1: `/daemon` exists but port 4000 is not yet accepting connections
 */
export const DAEMON_READINESS_PROBE_SCRIPT = [
  "if [ ! -x /daemon ]; then exit 2; fi",
  `if nc -z 127.0.0.1 ${LIVE_VERIFY_DAEMON_PORT} 2>/dev/null; then exit 0; fi`,
  `if grep -qE ':${LIVE_VERIFY_DAEMON_PORT_HEX}[[:space:]]+[0-9A-Fa-f]+:[0-9A-Fa-f]+[[:space:]]+0A' /proc/net/tcp /proc/net/tcp6 2>/dev/null; then exit 0; fi`,
  "exit 1",
].join("; ")

function tryParseLiveVerifyJson(raw: string): LiveVerifyResult | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    const validated = LiveVerifyResultSchema.safeParse(parsed)
    return validated.success ? validated.data : null
  } catch {
    return null
  }
}

/**
 * Parses structured `LiveVerifyResult` JSON from a verifier's stdout.
 *
 * First tries parsing the entire trimmed stdout as JSON, then falls back to
 * scanning trailing lines for a JSON object, and finally derives a single
 * check from the process exit code and stderr/stdout.
 */
export function parseLiveVerifyOutput(opts: {
  stdout: string
  stderr: string
  exitCode: number
}): LiveVerifyResult {
  const trimmedStdout = opts.stdout.trim()

  if (trimmedStdout.length > 0) {
    const direct = tryParseLiveVerifyJson(trimmedStdout)
    if (direct) return direct

    const lines = trimmedStdout.split(/\r?\n/)
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]?.trim() ?? ""
      if (!line.startsWith("{")) continue
      const parsedLine = tryParseLiveVerifyJson(line)
      if (parsedLine) return parsedLine
    }
  }

  const passed = opts.exitCode === 0
  const rawDetail = (opts.stderr.trim() || trimmedStdout).slice(
    0,
    MAX_FALLBACK_MESSAGE_CHARS,
  )

  return {
    passed,
    score: passed ? 1 : 0,
    max_score: 1,
    checks: [
      {
        name: "Verification",
        passed,
        ...(rawDetail
          ? { message: rawDetail }
          : passed
            ? {}
            : { message: `Verifier exited with code ${opts.exitCode}` }),
      },
    ],
  }
}

async function _fileExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function _waitForSessionReady(
  containerName: string,
  socketDir: string,
): Promise<void> {
  const deadline = Date.now() + LIVE_VERIFY_READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (
      (await _fileExists(`${socketDir}/main.sock`)) ||
      (await _fileExists(`${socketDir}/pty.sock`))
    ) {
      return
    }
    const inspect = await $({
      reject: false,
    })`docker inspect -f {{.State.Running}} ${containerName}`
    if (inspect.exitCode === 0 && inspect.stdout.trim() !== "true") {
      const logs = await $({ reject: false })`docker logs ${containerName}`
      throw new Error(
        `session container ${containerName} exited before becoming ready: ${
          (logs.stderr || logs.stdout).trim() || "no output"
        }`,
      )
    }
    await sleep(LIVE_VERIFY_POLL_INTERVAL_MS)
  }
  throw new Error(
    `session container ${containerName} did not become ready within ${LIVE_VERIFY_READY_TIMEOUT_MS}ms`,
  )
}

export type WaitForDaemonReadyDeps = {
  probe?: (containerName: string) => Promise<number>
  isContainerRunning?: (containerName: string) => Promise<boolean>
  getLogs?: (containerName: string) => Promise<string>
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  timeoutMs?: number
  pollIntervalMs?: number
}

async function defaultProbeDaemon(containerName: string): Promise<number> {
  const res = await $({
    reject: false,
    timeout: LIVE_VERIFY_DAEMON_READY_TIMEOUT_MS,
  })`docker exec ${containerName} sh -c ${DAEMON_READINESS_PROBE_SCRIPT}`
  return res.exitCode ?? 1
}

async function defaultIsContainerRunning(
  containerName: string,
): Promise<boolean> {
  const inspect = await $({
    reject: false,
  })`docker inspect -f {{.State.Running}} ${containerName}`
  return !(inspect.exitCode === 0 && inspect.stdout.trim() !== "true")
}

async function defaultGetContainerLogs(containerName: string): Promise<string> {
  const logs = await $({ reject: false })`docker logs ${containerName}`
  return (logs.stderr || logs.stdout).trim() || "no output"
}

/**
 * Waits for `/daemon` to listen on port 4000 inside a session container.
 * Non-daemon containers (where `/daemon` does not exist or is not executable)
 * return immediately after a single probe with zero sleep.
 */
export async function waitForDaemonReady(
  containerName: string,
  deps: WaitForDaemonReadyDeps = {},
): Promise<void> {
  const probe = deps.probe ?? defaultProbeDaemon
  const isContainerRunning =
    deps.isContainerRunning ?? defaultIsContainerRunning
  const getLogs = deps.getLogs ?? defaultGetContainerLogs
  const wait = deps.sleep ?? sleep
  const now = deps.now ?? Date.now
  const timeoutMs = deps.timeoutMs ?? LIVE_VERIFY_DAEMON_READY_TIMEOUT_MS
  const pollIntervalMs = deps.pollIntervalMs ?? LIVE_VERIFY_POLL_INTERVAL_MS

  const deadline = now() + timeoutMs
  while (true) {
    const code = await probe(containerName)
    if (code === 2 || code === 0) {
      return
    }
    if (!(await isContainerRunning(containerName))) {
      const logs = await getLogs(containerName)
      throw new Error(
        `session container ${containerName} exited before /daemon became ready: ${logs}`,
      )
    }
    if (now() >= deadline) {
      break
    }
    await wait(pollIntervalMs)
  }
  throw new Error(
    `/daemon in container ${containerName} did not start listening on port ${LIVE_VERIFY_DAEMON_PORT} within ${timeoutMs}ms`,
  )
}

/**
 * Runs a `grading_mode: "live_verify"` test end-to-end:
 *   1. Starts the testcase container in session mode,
 *   2. Waits for the session sockets and (if present) `/daemon` on port 4000,
 *   3. Executes `input` inside the container via `docker exec -i`,
 *   4. Pipes `packages/problems/data/problems/<slug>/verify.sh` into
 *      `docker exec -i <container> sh -s`,
 *   5. Parses stdout as `LiveVerifyResultSchema` (with exit-code fallback) and
 *      asserts `result.passed === pass`.
 */
async function _runLiveVerifyTest(
  slug: string,
  problemInfo: ParsedProblemConfig,
  testcaseId: number,
  input: string,
  pass: boolean,
): Promise<string | undefined> {
  const testcase = problemInfo.testcases.find((t) => t.id === testcaseId)
  if (!testcase) return `testcase ${testcaseId} not found`

  const sidecarConfig = testcase.sidecar ?? problemInfo.sidecar
  const sidecarSpec = sidecarConfig
    ? resolveSidecarSpec(
        sidecarConfig,
        problemSidecarImageName(slug, testcaseId),
      )
    : undefined

  const verifyScript = await _readOptionalVerifyScript(slug)
  if (verifyScript === undefined && !sidecarSpec?.verify_via_admin_sock) {
    return `failed to read verify.sh for ${slug}: missing`
  }

  const image = problemImageName(slug, testcaseId)
  const resolvedLimits = resolveProblemResourceLimits(
    problemInfo.resource_limits,
    "session",
  )
  const memoryMb = Math.max(
    resolvedLimits.memory_mb,
    problemInfo.runtime === "linux-container" ? 256 : 64,
  )
  const cpus = Math.max(
    resolvedLimits.cpus,
    problemInfo.runtime === "linux-container" ? 0.5 : 0.1,
  )
  const timeoutMs = Math.max(resolvedLimits.timeout_ms, SUBMISSION_TIMEOUT_MS)
  const solutionShell =
    problemInfo.runtime === "linux-container" ? "bash" : "sh"

  await mkdir(env.WORKING_DIR, { recursive: true })
  const socketDir = await mkdtemp(`${env.WORKING_DIR}/live-verify-`)
  const containerName = `easyshell-test-${randomBytes(8).toString("hex")}`
  let sidecar: ActiveSidecarHarness | undefined

  try {
    await chmod(socketDir, 0o777)

    if (sidecarSpec) {
      sidecar = await _startSidecarHarness(
        containerName,
        sidecarSpec,
        timeoutMs,
      )
    }

    const networkArg = sidecar
      ? sidecar.networkName
      : resolvedLimits.network_mode

    await $({
      timeout: timeoutMs,
    })`docker run -d --pull=never --name ${containerName} --network ${networkArg} --pids-limit 256 --ulimit core=0 -m ${`${memoryMb}m`} --cpus ${String(cpus)} -v ${socketDir}:/tmp/easyshell ${image} -mode session`

    await _waitForSessionReady(containerName, socketDir)
    await waitForDaemonReady(containerName)

    if (input.length > 0) {
      const execRes = await $({
        input,
        timeout: timeoutMs,
        reject: false,
      })`docker exec -i -w /home ${containerName} ${solutionShell} -s`
      if (execRes.timedOut) {
        return `solution timed out after ${timeoutMs}ms`
      }
    }

    let result: LiveVerifyResult | undefined
    let verifyStdout = ""
    let verifyStderr = ""

    if (verifyScript !== undefined) {
      const verifyRes = await $({
        input: verifyScript,
        timeout: timeoutMs,
        reject: false,
      })`docker exec -i ${containerName} sh -s`
      if (verifyRes.timedOut) {
        return `verifier timed out after ${timeoutMs}ms`
      }
      verifyStdout = verifyRes.stdout
      verifyStderr = verifyRes.stderr
      result = parseLiveVerifyOutput({
        stdout: verifyRes.stdout,
        stderr: verifyRes.stderr,
        exitCode: verifyRes.exitCode ?? 1,
      })
    }

    if (sidecar && sidecarSpec?.verify_via_admin_sock) {
      const adminResult = await _querySidecarAdminVerify(
        sidecar.adminSocketPath,
      )
      result = result ? _combineVerifyResults(result, adminResult) : adminResult
    }

    if (!result) {
      return `no verification mechanism configured for ${slug}`
    }

    if (result.passed !== pass) {
      if (process.env.DEBUG_STDOUT) {
        console.debug(
          `live_verify (${slug}-${testcaseId} stdout): ${verifyStdout}`,
        )
        console.debug(
          `live_verify (${slug}-${testcaseId} stderr): ${verifyStderr}`,
        )
      }
      return `expected to ${pass ? "pass" : "fail"} (got passed=${result.passed}, score=${result.score}/${result.max_score}) with input: ${input}`
    }
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  } finally {
    await $({ reject: false })`docker rm --force ${containerName}`
    if (sidecar) {
      await $({
        reject: false,
      })`docker rm --force ${sidecar.sidecarContainerName}`
      await $({ reject: false })`docker network rm ${sidecar.networkName}`
      await rm(sidecar.sidecarDir, { recursive: true, force: true })
    }
    await rm(socketDir, { recursive: true, force: true })
  }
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
