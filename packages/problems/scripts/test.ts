import { randomBytes } from "crypto"
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "fs/promises"
import { resolve } from "path"
import { pathToFileURL } from "url"
import { $ } from "execa"

import { getProblemInfo, getProblems } from "@easyshell/problems"
import { problemImageName } from "@easyshell/problems/image"
import {
  LiveVerifyResultSchema,
  resolveProblemResourceLimits,
  type LiveVerifyResult,
  type ParsedProblemConfig,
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

          const problems = await getProblems()
          for (const series of SeriesList) {
            const problems = series.sections.map((s) => s.problems).flat()
            if (new Set(problems).size !== problems.length) {
              return `(series: ${series.slug}) duplicate problem slugs`
            }

            for (const problemSlug of problems) {
              if (!problems.includes(problemSlug))
                return `(series: ${series.slug}) problem slug ${problemSlug} not found`
            }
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
              tests.push({
                name: `(${slug}) assert verify.sh exists`,
                callable: async () => {
                  const { error } = await neverThrow(
                    assertFileExists(`${PROBLEM_DIR}/verify.sh`),
                  )
                  if (error) return error.message
                },
              })
            }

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
  const testcase = (await getProblemInfo(slug)).testcases.find(
    (t) => t.id === testcaseId,
  )
  if (!testcase) return `testcase ${testcaseId} not found`

  const verifyScript = await _readOptionalVerifyScript(slug)

  const { error, data } = await neverThrow(
    _runSubmission(problemImageName(slug, testcaseId), input, verifyScript),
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
): Promise<{ output: ContainerOutput; verifyResult?: LiveVerifyResult }> {
  await mkdir(env.WORKING_DIR, { recursive: true })
  const dir = await mkdtemp(`${env.WORKING_DIR}/test-`)
  const inputPath = `${dir}/input.sh`
  const containerName = `easyshell-test-${randomBytes(8).toString("hex")}`
  try {
    await writeFile(inputPath, input)
    await chmod(inputPath, 0o444)

    // Tests use the image as built or pulled, never a registry copy.
    // Run detached in `-mode hold` with `/input.sh:ro` (zero writable `/output.json`).
    await $({
      timeout: SUBMISSION_TIMEOUT_MS,
    })`docker run -d --pull=never --name ${containerName} --network none --pids-limit 256 --ulimit core=0 -m ${SUBMISSION_MEMORY} --cpus ${SUBMISSION_CPUS} -v ${inputPath}:/input.sh:ro ${image} -mode hold`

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

  const verifyScriptPath = `${PROBLEMS_DIR}/${slug}/verify.sh`
  const { error: readErr, data: verifyScript } = await neverThrow(
    readFile(verifyScriptPath, "utf8"),
  )
  if (readErr || verifyScript === undefined) {
    return `failed to read verify.sh for ${slug}: ${readErr?.message ?? "missing"}`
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

  try {
    await chmod(socketDir, 0o777)

    await $({
      timeout: timeoutMs,
    })`docker run -d --pull=never --name ${containerName} --network ${resolvedLimits.network_mode} --pids-limit 256 --ulimit core=0 -m ${`${memoryMb}m`} --cpus ${String(cpus)} -v ${socketDir}:/tmp/easyshell ${image} -mode session`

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

    const verifyRes = await $({
      input: verifyScript,
      timeout: timeoutMs,
      reject: false,
    })`docker exec -i ${containerName} sh -s`
    if (verifyRes.timedOut) {
      return `verifier timed out after ${timeoutMs}ms`
    }

    const result = parseLiveVerifyOutput({
      stdout: verifyRes.stdout,
      stderr: verifyRes.stderr,
      exitCode: verifyRes.exitCode ?? 1,
    })

    if (result.passed !== pass) {
      if (process.env.DEBUG_STDOUT) {
        console.debug(
          `live_verify (${slug}-${testcaseId} stdout): ${verifyRes.stdout}`,
        )
        console.debug(
          `live_verify (${slug}-${testcaseId} stderr): ${verifyRes.stderr}`,
        )
      }
      return `expected to ${pass ? "pass" : "fail"} (got passed=${result.passed}, score=${result.score}/${result.max_score}) with input: ${input}`
    }
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  } finally {
    await $({ reject: false })`docker rm --force ${containerName}`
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
