// Which exam answers count, and what the learner sees until the score is final.
// No runner is connected, so the tests end the testcases in the database.

import { randomUUID } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test, type Page } from "@playwright/test"
import postgres from "postgres"

type Outcome = "passed" | "wrong" | "running" | "failed"

const TASKS = [
  { problemId: 3, slug: "find-that-file", title: "Find That File" },
  { problemId: 1, slug: "say-hello", title: "Say Hello" },
] as const
const [TASK_1, TASK_2] = TASKS
const RUNNER_OFFLINE = "runner abc is stale"
const SCRIPT_FAILURE = "after the script started: fs snapshot timed out"
const DOCKER_FAILURE = "not the script's fault: fs snapshot timed out"

let websiteUrl: string
let sql: postgres.Sql
let userId: string
let otherUserId: string
let signedIn: Awaited<
  ReturnType<import("@playwright/test").APIRequestContext["storageState"]>
>

// One guest account for every test, as guest sign-ins are rate limited.
test.beforeAll(async ({ playwright }) => {
  const state = JSON.parse(
    fs.readFileSync(
      path.join(os.tmpdir(), "easyshell-e2e-browser-state.json"),
      "utf8",
    ),
  ) as { websiteUrl: string; databaseUrl: string }
  websiteUrl = state.websiteUrl
  sql = postgres(state.databaseUrl, { max: 4 })

  const signIn = async () => {
    const request = await playwright.request.newContext()
    let id = ""
    await expect(async () => {
      const response = await request.post(
        `${websiteUrl}/api/auth/sign-in/anonymous`,
        { headers: { origin: websiteUrl }, data: {} },
      )
      expect(response.status()).toBe(200)
      id = ((await response.json()) as { user: { id: string } }).user.id
    }).toPass({ intervals: [3_000], timeout: 25_000 })
    const cookies = await request.storageState()
    await request.dispose()
    return { id, cookies }
  }
  const user = await signIn()
  userId = user.id
  signedIn = user.cookies
  otherUserId = (await signIn()).id
})

test.beforeEach(async ({ context }) => {
  await context.addCookies(signedIn.cookies)
  const users = [userId, otherUserId]
  await sql`delete from easyshell_exam_attempt where user_id in ${sql(users)}`
  await sql`delete from easyshell_verification where identifier like 'exam-answer:%' or identifier like 'live-eval-lock:%'`
  const submissions = sql`
    select id from easyshell_submissions where user_id in ${sql(users)}`
  await sql`delete from easyshell_submission_testcase where submission_id in (${submissions})`
  await sql`delete from easyshell_submission_testcase_queue where submission_id in (${submissions})`
  await sql`delete from easyshell_submissions where user_id in ${sql(users)}`
})

test.afterAll(async () => {
  await sql.end()
})

type Exam = { id: number; url: string; questionIds: number[] }

/** An exam with a task for each of `TASKS`, worth 10 points each. */
async function startExam({
  startedMinutesAgo = 5,
  endsInMinutes = 60,
}: { startedMinutesAgo?: number; endsInMinutes?: number } = {}): Promise<Exam> {
  const [attempt] = await sql<Array<{ id: number }>>`
    insert into easyshell_exam_attempt
      (user_id, exam_slug, track_slug, title, duration_seconds, passing_score, started_at, expires_at)
    values (${userId}, 'lfcs-quick-mock', 'lfcs', 'Exam', 3600, 50,
      now() - ${startedMinutesAgo} * interval '1 minute',
      now() + ${endsInMinutes} * interval '1 minute')
    returning id`
  const id = attempt!.id
  const questionIds: number[] = []
  for (const [i, { problemId, slug }] of TASKS.entries()) {
    const [question] = await sql<Array<{ id: number }>>`
      insert into easyshell_exam_attempt_question
        (attempt_id, position, problem_id, problem_slug, domain_slug, domain_title, weight, max_points)
      values (${id}, ${i + 1}, ${problemId}, ${slug}, ${`domain-${i}`}, ${`Domain ${i + 1}`}, 10, 10)
      returning id`
    questionIds.push(question!.id)
  }
  return { id, url: `${websiteUrl}/exams/${id}`, questionIds }
}

/** Ends the exam `minutesAgo`, as if its time ran out then. */
async function runOutOfTime(exam: Exam, minutesAgo = 0) {
  await sql`
    update easyshell_exam_attempt set
      expires_at = now() - ${minutesAgo} * interval '1 minute',
      -- Set already if a page noticed the end before.
      submitted_at = case when submitted_at is not null
        then now() - ${minutesAgo} * interval '1 minute' end
    where id = ${exam.id}`
}

async function endTestcases(
  submissionId: number,
  outcome: Outcome,
  { error = RUNNER_OFFLINE, minutesAgo = 0, attempts = 3, runs = 3 } = {},
) {
  await sql.begin(async (tx) => {
    // The coordinator keeps claiming waiting testcases and putting them back.
    await tx`
      update easyshell_submission_testcase_queue
      set status = ${outcome === "running" || outcome === "failed" ? outcome : "finished"},
        last_error = ${outcome === "failed" ? error : null}, attempts = ${attempts},
        claimed_by = null, updated_at = now() - ${minutesAgo} * interval '1 minute'
      where submission_id = ${submissionId}`
    if (outcome === "running") return
    for (let run = 0; outcome === "failed" && run < runs; run++) {
      const jobId = `e2e-${randomUUID()}`
      await tx`
        insert into easyshell_execution_job
          (id, container_name, runner_id, mode, image, submission_id, testcase_id, status, error_message, finished_at)
        values (${jobId}, ${jobId}, 'unassigned', 'submission', '', ${submissionId}, 1, 'failed', ${error}, now())`
    }
    await tx`
      insert into easyshell_submission_testcase
        (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
      select submission_id, testcase_id, '',
        ${outcome === "failed" ? `coordinator: max attempts exceeded (3): ${error}` : ""},
        ${outcome === "failed" ? -1 : 0}, now(), now(), ${outcome === "passed"}
      from easyshell_submission_testcase_queue where submission_id = ${submissionId}
      on conflict (submission_id, testcase_id) do update
      set success = excluded.success, exit_code = excluded.exit_code, stderr = excluded.stderr`
  })
}

/** Stores a submission from the page of `exam`, sent `at`, an SQL expression. */
async function storeAnswer(
  problemId: number,
  outcome: Outcome,
  {
    exam,
    at = sql`now() - interval '1 minute'`,
    by = userId,
    ...end
  }: {
    exam?: Exam
    at?: postgres.PendingQuery<postgres.Row[]>
    by?: string
    error?: string
    minutesAgo?: number
    attempts?: number
    runs?: number
  } = {},
): Promise<number> {
  const [submission] = await sql<Array<{ id: number }>>`
    insert into easyshell_submissions (user_id, problem_id, input, submitted_at)
    values (${by}, ${problemId}, 'true', ${at}) returning id`
  await sql`
    insert into easyshell_submission_testcase_queue (submission_id, testcase_id, status)
    values (${submission!.id}, 1, 'running')`
  if (exam) {
    const question = TASKS.findIndex((task) => task.problemId === problemId)
    await sql`
      insert into easyshell_verification (id, identifier, value, expires_at)
      values (${randomUUID()}, ${`exam-answer:${submission!.id}`},
        ${String(exam.questionIds[Math.max(question, 0)])}, now() + interval '1 day')`
  }
  await endTestcases(submission!.id, outcome, end)
  return submission!.id
}

/** Submits an answer on the page. Returns once the server has stored it. */
async function submitAnswer(page: Page, text: string): Promise<number> {
  await page.getByTestId("exam-script-input").fill(text)
  await page.getByTestId("exam-script-submit-btn").click()
  return storedSubmission(text)
}

/** Submits an answer on the normal problem page. */
async function practise(page: Page, text: string): Promise<number> {
  await page.goto(`${websiteUrl}/problems/${TASK_1.slug}?tab=submissions`)
  await page
    .getByRole("textbox", { name: "Shell command submission" })
    .fill(text)
  await page.getByRole("button", { name: "Submit", exact: true }).click()
  return storedSubmission(text)
}

async function storedSubmission(text: string): Promise<number> {
  let id = 0
  await expect
    .poll(async () => {
      const [row] = await sql<Array<{ id: number }>>`
        select s.id from easyshell_submissions s
        where user_id = ${userId} and input = ${text} and exists (
          select 1 from easyshell_submission_testcase_queue where submission_id = s.id)`
      id = row?.id ?? 0
      return id
    })
    .not.toBe(0)
  await endTestcases(id, "running")
  return id
}

async function finishExam(page: Page) {
  await page.getByTestId("finish-exam-btn").click()
  await page.getByTestId("confirm-finish-exam-btn").click()
}

const badge = (page: Page) => page.getByTestId("exam-result-badge")
const score = (page: Page) => page.getByTestId("exam-total-score")
const row = (page: Page, task: { title: string }) =>
  page.getByRole("row").filter({ hasText: task.title })
const nav = (page: Page, position: number) =>
  page.getByTestId(`exam-question-nav-${position}`)

test.describe("an answer submitted in time counts", () => {
  test("when the learner opens another task while it is graded", async ({
    page,
  }) => {
    const exam = await startExam()
    await page.goto(exam.url)
    const id = await submitAnswer(page, "echo switched")
    await nav(page, 2).click()
    await expect(nav(page, 1)).toContainText("Grading")

    await endTestcases(id, "passed")
    await expect(nav(page, 1)).toContainText("10/10")
    await expect(page.getByText("Task 1 passed! +10 pts")).toBeVisible()
    await finishExam(page)
    await expect(badge(page)).toHaveText("PASS")
    await expect(score(page)).toHaveText("10 / 20")
  })

  test("when the page is reloaded while it is graded", async ({ page }) => {
    const exam = await startExam()
    await page.goto(exam.url)
    const id = await submitAnswer(page, "echo reloaded")
    await page.reload()
    await expect(
      page.getByText("Submitted and being graded. It counts even if"),
    ).toBeVisible()

    await endTestcases(id, "passed")
    await expect(nav(page, 1)).toContainText("10/10")
  })

  test("when the page is closed and it is graded after time ran out", async ({
    page,
  }) => {
    const exam = await startExam()
    await page.goto(exam.url)
    const id = await submitAnswer(page, "echo closed")
    await page.goto("about:blank")
    await runOutOfTime(exam)
    await endTestcases(id, "passed")

    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("PASS")
    await expect(score(page)).toHaveText("10 / 20")
  })

  test("when the exam is finished while it is graded", async ({ page }) => {
    const exam = await startExam()
    await page.goto(exam.url)
    const id = await submitAnswer(page, "echo finished")
    await finishExam(page)

    await expect(badge(page)).toHaveText("BEING GRADED")
    await expect(score(page)).toHaveText("—")
    await expect(row(page, TASK_1)).toContainText("Being graded")
    const announcement = page
      .getByRole("status")
      .filter({ hasText: "still being graded" })
    await expect(announcement).toContainText(
      "Your score will appear here within 30 minutes",
    )
    await page.goto(`${websiteUrl}/exams`)
    const attempt = page.getByRole("row").filter({ hasText: `#${exam.id}` })
    await expect(attempt).toContainText("Being graded")

    // It updates by itself.
    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("BEING GRADED")
    const announced = (await announcement.elementHandle())!
    await endTestcases(id, "passed")
    await expect(badge(page)).toHaveText("PASS")
    // Screen readers only read a change if the element stays.
    expect(
      await announced.evaluate(
        (element) =>
          element.isConnected &&
          element.role === "status" &&
          element.textContent,
      ),
    ).toContain("You scored 50%")
    await expect(score(page)).toHaveText("10 / 20")
    await page.goto(`${websiteUrl}/exams`)
    await expect(attempt).toContainText("Passed")
  })

  test("when grading takes longer than the page waits", async ({ page }) => {
    await page.clock.install()
    const exam = await startExam()
    await page.goto(exam.url)
    const submit = page.getByTestId("exam-script-submit-btn")
    const id = await submitAnswer(page, "echo slow")
    await expect(async () => {
      await page.clock.fastForward(1_000)
      await expect(submit).toHaveText("Grading...", { timeout: 200 })
    }).toPass()
    await expect(async () => {
      await page.clock.fastForward(5_000)
      await expect(submit).toBeEnabled({ timeout: 200 })
    }).toPass({ intervals: [100], timeout: 25_000 })

    await endTestcases(id, "passed")
    await expect(async () => {
      await page.clock.fastForward(1_000)
      await expect(nav(page, 1)).toContainText("10/10", { timeout: 200 })
    }).toPass({ intervals: [100], timeout: 25_000 })
  })

  test("even if it is stored only after another tab ended the exam", async ({
    context,
    page,
  }) => {
    for (const otherAnswer of ["failed", "wrong"] as const) {
      const exam = await startExam()
      const other = await storeAnswer(TASK_2.problemId, otherAnswer, { exam })
      await page.goto(exam.url)
      const text = `echo ${otherAnswer}`
      await page.getByTestId("exam-script-input").fill(text)
      await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext(${`queue:${userId}`}))`
        await page.getByTestId("exam-script-submit-btn").click()
        await expect
          .poll(async () => {
            const waiting = await sql`
              select 1 from pg_stat_activity
              where datname = current_database() and wait_event = 'advisory'`
            return waiting.length
          })
          .toBe(1)
        await runOutOfTime(exam)
        const tab = await context.newPage()
        await tab.goto(`${websiteUrl}/exams`)
        await expect(
          tab.getByRole("row").filter({ hasText: `#${exam.id}` }),
        ).toContainText(otherAnswer === "failed" ? "Being graded" : "0 / 20")
        await tab.close()
      })

      if (otherAnswer === "failed") {
        await endTestcases(await storedSubmission(text), "passed")
        await endTestcases(other, "passed")
        await page.goto(exam.url)
        await expect(score(page)).toHaveText("20 / 20")
      } else {
        // The score was final already, and stays the same.
        await expect(page.getByText("Exam has ended").first()).toBeVisible()
        await page.goto(exam.url)
        await expect(score(page)).toHaveText("0 / 20")
      }
    }
  })
})

test.describe("an answer doesn't count", () => {
  test("if it was submitted before the exam or after its end, to the millisecond", async ({
    page,
  }) => {
    const exam = await startExam({ endsInMinutes: -1 })
    const at = (column: "started_at" | "expires_at", ms: number) => sql`
      (select ${sql(column)} + ${ms} * interval '1 millisecond'
       from easyshell_exam_attempt where id = ${exam.id})`
    // Older websites and the coordinator use the database's clock.
    await sql`
      update easyshell_exam_attempt set
        started_at = date_trunc('milliseconds', started_at),
        expires_at = date_trunc('milliseconds', expires_at)
      where id = ${exam.id}`
    await storeAnswer(TASK_1.problemId, "passed", {
      exam,
      at: at("started_at", -1),
    })
    await storeAnswer(TASK_1.problemId, "passed", {
      exam,
      at: at("expires_at", 1),
    })
    await storeAnswer(TASK_2.problemId, "passed", {
      exam,
      at: at("expires_at", 0),
    })

    await page.goto(exam.url)
    await expect(row(page, TASK_1)).toContainText("Unanswered")
    await expect(row(page, TASK_2)).toContainText("Passed")
    await expect(score(page)).toHaveText("10 / 20")
  })

  test("if it is for another problem or from another learner", async ({
    page,
  }) => {
    const exam = await startExam()
    await storeAnswer(2, "passed", { exam })
    await storeAnswer(TASK_1.problemId, "passed", { exam, by: otherUserId })
    await page.goto(exam.url)
    await finishExam(page)
    await expect(badge(page)).toHaveText("FAIL")
    await expect(score(page)).toHaveText("0 / 20")
  })

  test("if it was given in another running exam with the same task", async ({
    page,
  }) => {
    const other = await startExam()
    const exam = await startExam()
    await page.goto(exam.url)
    await endTestcases(await submitAnswer(page, "echo here"), "passed")
    await expect(nav(page, 1)).toContainText("10/10")

    await page.goto(other.url)
    await expect(page.getByText("Unanswered")).toBeHidden()
    await expect(page.getByTestId("exam-progress-counter")).toContainText(
      "0 / 2 answered",
    )
    await finishExam(page)
    await expect(row(page, TASK_1)).toContainText("Unanswered")
  })

  for (const running of [1, 2]) {
    const during = `during ${running} running exam${running === 1 ? "" : "s"}`

    test(`if it is right but was sent from the problem page ${during}`, async ({
      page,
    }) => {
      const exams: Exam[] = []
      for (let i = 0; i < running; i++) exams.push(await startExam())
      await endTestcases(await practise(page, "echo practice"), "passed")
      for (const exam of exams) {
        await page.goto(exam.url)
        await expect(page.getByTestId("exam-progress-counter")).toContainText(
          "0 / 2 answered",
        )
        await finishExam(page)
        await expect(row(page, TASK_1)).toContainText("Unanswered")
        await expect(score(page)).toHaveText("0 / 20")
      }
    })

    test(`if it couldn't be graded and was sent from the problem page ${during}`, async ({
      page,
    }) => {
      const exams: Exam[] = []
      for (let i = 0; i < running; i++) {
        const exam = await startExam({ startedMinutesAgo: 60 })
        exams.push(exam)
        await page.goto(exam.url)
        await endTestcases(await submitAnswer(page, `echo ${i}`), "wrong")
      }
      await endTestcases(await practise(page, "echo practice"), "failed")
      await sql`
        update easyshell_submissions set submitted_at = now() - interval '32 minutes'
        where user_id = ${userId}`
      for (const exam of exams) {
        await runOutOfTime(exam, 31)
        await page.goto(exam.url)
        await expect(row(page, TASK_1)).toContainText("Failed")
        await expect(score(page)).toHaveText("0 / 20")
      }
    })
  }

  test("if the exam has ended when the server gets it", async ({ page }) => {
    for (const end of ["time ran out", "finished in another tab"]) {
      const exam = await startExam()
      await page.goto(exam.url)
      await page.getByTestId("exam-script-input").fill("echo late")
      if (end === "time ran out") await runOutOfTime(exam)
      else {
        await sql`
          update easyshell_exam_attempt set status = 'completed', submitted_at = now()
          where id = ${exam.id}`
      }
      await page.getByTestId("exam-script-submit-btn").click()
      await expect(page.getByText("Exam has ended").first()).toBeVisible()
      const stored = await sql`
        select 1 from easyshell_submissions where user_id = ${userId}`
      expect(stored).toHaveLength(0)
      await page.goto(exam.url)
      await expect(score(page)).toHaveText("0 / 20")
    }
  })
})

test("the best answer counts when results arrive at once", async ({
  context,
}) => {
  const tabs = [await context.newPage(), await context.newPage()]
  for (let round = 0; round < 5; round++) {
    const exam = await startExam()
    await sql`update easyshell_submissions set submitted_at = '2020-01-01' where user_id = ${userId}`
    const ids = [
      await storeAnswer(TASK_1.problemId, "running", { exam }),
      await storeAnswer(TASK_1.problemId, "running", { exam }),
    ]
    for (const tab of tabs) {
      await tab.goto(exam.url)
      await expect(nav(tab, 1)).toContainText("Grading")
    }

    // Makes both tabs ask for the results in the same moment.
    const right = round % 2
    await sql.begin(async (tx) => {
      await tx`select 1 from easyshell_exam_attempt where id = ${exam.id} for update`
      await expect
        .poll(async () => {
          const waiting = await sql`
            select 1 from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'`
          return waiting.length
        })
        .toBeGreaterThanOrEqual(2)
      await Promise.all(
        ids.map((id, i) => endTestcases(id, i === right ? "passed" : "wrong")),
      )
    })
    await Promise.all(
      tabs.map((tab) => expect(nav(tab, 1)).toContainText("10/10")),
    )
    const [question] = await sql`
      select earned_points, passed, submission_id from easyshell_exam_attempt_question
      where id = ${exam.questionIds[0]!}`
    expect(question).toEqual({
      earned_points: 10,
      passed: true,
      submission_id: ids[right],
    })
  }
})

test.describe("an answer that couldn't be graded", () => {
  test("is graded again by itself, without an open page", async () => {
    test.setTimeout(90_000)
    const status = async (submissionId: number) => {
      const [queued] = await sql<
        Array<{ status: string; attempts: number; results: number }>
      >`
        select status, attempts, (
          select count(*)::int from easyshell_submission_testcase t
          where t.submission_id = q.submission_id) as results
        from easyshell_submission_testcase_queue q where submission_id = ${submissionId}`
      // Without a runner, the coordinator claims it and puts it back.
      return queued!.status === "failed" ? "failed" : "queued"
    }

    const finished = await startExam({ endsInMinutes: -1 })
    const old = { minutesAgo: 3 }
    const at = sql`now() - interval '2 minutes'`
    const afterExam = await storeAnswer(TASK_1.problemId, "failed", {
      exam: finished,
      ...old,
      attempts: 50,
      at,
    })
    const scriptFailure = await storeAnswer(TASK_2.problemId, "failed", {
      exam: finished,
      ...old,
      error: SCRIPT_FAILURE,
      at,
    })
    const tooRecent = await storeAnswer(TASK_1.problemId, "failed", {
      exam: finished,
      minutesAgo: 0,
      at,
    })
    const notAnExam = await storeAnswer(2, "failed", {
      exam: finished,
      ...old,
      at,
    })
    const practice = await storeAnswer(TASK_1.problemId, "failed", {
      ...old,
      at,
    })
    const beforeExam = await storeAnswer(TASK_1.problemId, "failed", {
      exam: finished,
      ...old,
      at: sql`now() - interval '1 hour'`,
    })
    await expect
      .poll(() => status(afterExam), { timeout: 45_000 })
      .toBe("queued")
    expect(await status(scriptFailure)).toBe("queued")
    expect(await status(tooRecent)).toBe("failed")
    expect(await status(notAnExam)).toBe("failed")
    expect(await status(practice)).toBe("failed")
    expect(await status(beforeExam)).toBe("failed")
    const results = await sql`
      select 1 from easyshell_submission_testcase where submission_id = ${afterExam}`
    expect(results).toHaveLength(0)
    await sql`delete from easyshell_exam_attempt where id = ${finished.id}`

    // While the exam is running, only so many times.
    const exam = await startExam()
    const fewAttempts = await storeAnswer(TASK_1.problemId, "failed", {
      exam,
      ...old,
    })
    const manyAttempts = await storeAnswer(TASK_1.problemId, "failed", {
      exam,
      ...old,
      attempts: 12,
    })
    await expect
      .poll(() => status(fewAttempts), { timeout: 45_000 })
      .toBe("queued")
    expect(await status(manyAttempts)).toBe("failed")
  })

  test("doesn't use up the learner's limit while it is graded again", async ({
    page,
  }) => {
    const exam = await startExam()
    // As many testcases as a guest can have waiting.
    const id = await storeAnswer(TASK_1.problemId, "running", { exam })
    await sql`
      insert into easyshell_submission_testcase_queue (submission_id, testcase_id, status)
      select ${id}, generate_series(2, 5), 'running'`
    const wait = (attempts: number) => sql`
      update easyshell_submission_testcase_queue
      set status = 'pending', attempts = ${attempts}, claimed_by = null, updated_at = now()
      where submission_id = ${id}`
    await wait(3)
    await page.goto(exam.url)
    await nav(page, 2).click()
    await endTestcases(await submitAnswer(page, "echo accepted"), "wrong")

    // Those the learner asked for still count.
    await wait(0)
    await page.reload()
    await nav(page, 2).click()
    await page.getByTestId("exam-script-input").fill("echo refused")
    await page.getByTestId("exam-script-submit-btn").click()
    await expect(page.getByText("Failed to submit command")).toBeVisible()
  })

  test("is waited for, and counts if it is graded in the end", async ({
    page,
  }) => {
    const exam = await startExam({ endsInMinutes: -1 })
    const at = sql`now() - interval '2 minutes'`
    const id = await storeAnswer(TASK_1.problemId, "failed", { exam, at })
    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("BEING GRADED")
    await endTestcases(id, "passed")
    await expect(score(page)).toHaveText("10 / 20")
  })

  test("leaves its task out of the score, and the report says why", async ({
    page,
  }) => {
    const exam = await startExam({ startedMinutesAgo: 90, endsInMinutes: -31 })
    const at = sql`now() - interval '32 minutes'`
    await storeAnswer(TASK_1.problemId, "failed", {
      exam,
      at,
      error: DOCKER_FAILURE,
    })
    await storeAnswer(TASK_2.problemId, "passed", { exam, at })
    await page.goto(exam.url)

    await expect(badge(page)).toHaveText("PASS")
    await expect(score(page)).toHaveText("10 / 10")
    await expect(page.getByTestId("exam-left-out-note")).toContainText(
      "1 task couldn't be graded because of a problem on our side, so it's left out of your score.",
    )
    await expect(row(page, TASK_1)).toContainText("Not graded")
    await expect(row(page, TASK_1)).toContainText("Left out of your score")
    await expect(page.getByText("No tasks graded")).toBeVisible()
    await expect(page.locator("body")).not.toContainText("0 / 0")
    await page.goto(`${websiteUrl}/exams`)
    await expect(
      page.getByRole("row").filter({ hasText: `#${exam.id}` }),
    ).toContainText("10 / 10 (100%)")
  })

  test("leaves its task out if the runners stay offline", async ({ page }) => {
    const exam = await startExam({ startedMinutesAgo: 90, endsInMinutes: -31 })
    const at = sql`now() - interval '32 minutes'`
    await storeAnswer(TASK_1.problemId, "running", { exam, at })
    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("FAIL")
    await expect(score(page)).toHaveText("0 / 10")
    await expect(row(page, TASK_1)).toContainText("Left out of your score")
    await expect(row(page, TASK_2)).toContainText("Unanswered")
  })

  test("leaves the exam without a score if there is nothing else", async ({
    page,
  }) => {
    const exam = await startExam({ startedMinutesAgo: 90, endsInMinutes: -31 })
    const at = sql`now() - interval '32 minutes'`
    await storeAnswer(TASK_1.problemId, "failed", { exam, at })
    await storeAnswer(TASK_2.problemId, "running", { exam, at })
    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("NOT GRADED")
    await expect(score(page)).toHaveText("—")
    await expect(
      page.getByText("It counts as neither a pass nor a fail"),
    ).toBeVisible()
    await expect(page.getByText("none graded")).toBeVisible()
    await expect(page.locator("body")).not.toContainText("0 / 0")
    await page.goto(`${websiteUrl}/exams`)
    const attempt = page.getByRole("row").filter({ hasText: `#${exam.id}` })
    await expect(attempt).toContainText("Not graded")
    await expect(attempt).not.toContainText("Did Not Pass")
  })

  test("gets no points if its own script may be the reason", async ({
    page,
  }) => {
    const exam = await startExam({ startedMinutesAgo: 90, endsInMinutes: -31 })
    const at = sql`now() - interval '32 minutes'`
    await storeAnswer(TASK_1.problemId, "failed", {
      exam,
      at,
      error: SCRIPT_FAILURE,
    })
    await storeAnswer(TASK_2.problemId, "wrong", { exam, at })
    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("FAIL")
    await expect(score(page)).toHaveText("0 / 20")
    // Nobody knows if the answer was wrong, so the report doesn't say so.
    await expect(row(page, TASK_1)).toContainText("Not graded")
    await expect(row(page, TASK_1)).toContainText(
      "We couldn't grade it because the run of your script kept failing, so it gets no points.",
    )
    await expect(row(page, TASK_1)).not.toContainText(/wrong|Failed/)
    await expect(row(page, TASK_2)).toContainText("Failed")
    await expect(row(page, TASK_2)).not.toContainText("couldn't grade")
  })

  test("gets no points for that reason even if it is retried just before the limit", async ({
    page,
  }) => {
    const exam = await startExam({ startedMinutesAgo: 90, endsInMinutes: -29 })
    const at = sql`now() - interval '32 minutes'`
    const id = await storeAnswer(TASK_1.problemId, "failed", {
      exam,
      at,
      error: SCRIPT_FAILURE,
    })
    await page.goto(
      `${websiteUrl}/problems/${TASK_1.slug}?tab=submissions&submission=${id}`,
    )
    await page.getByRole("button", { name: "Retry ungraded testcases" }).click()
    await expect
      .poll(async () => {
        const [queued] = await sql<Array<{ status: string }>>`
          select status from easyshell_submission_testcase_queue where submission_id = ${id}`
        return queued!.status
      })
      .not.toBe("failed")

    await runOutOfTime(exam, 31)
    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("FAIL")
    await expect(score(page)).toHaveText("0 / 20")
    await expect(row(page, TASK_1)).toContainText("kept failing")
  })

  test("is left out if its script may be the reason only once", async ({
    page,
  }) => {
    const exam = await startExam({ startedMinutesAgo: 90, endsInMinutes: -31 })
    const at = sql`now() - interval '32 minutes'`
    const id = await storeAnswer(TASK_1.problemId, "failed", {
      exam,
      at,
      error: SCRIPT_FAILURE,
      runs: 1,
    })
    await endTestcases(id, "failed")
    await page.goto(exam.url)
    await expect(row(page, TASK_1)).toContainText("Left out of your score")
  })
})

test.describe("a runner that disappears while a script is running", () => {
  /** Stores an answer that a runner is working on, then the runner's power fails. */
  async function losePower(
    exam: Exam,
    at: postgres.PendingQuery<postgres.Row[]>,
  ) {
    const runnerId = `e2e-${randomUUID()}`
    const jobId = `e2e-${randomUUID()}`
    const id = await storeAnswer(TASK_1.problemId, "running", { exam, at })
    await sql.begin(async (tx) => {
      // It accepted the job, so the script had started. Nothing listens there now.
      await tx`
        insert into easyshell_runner
          (id, name, public_url, secret_hash, secret_ciphertext, secret_nonce, last_seen_at)
        values (${runnerId}, ${runnerId}, 'http://127.0.0.1:9', '', '', '', now() - interval '1 minute')`
      await tx`
        insert into easyshell_execution_job
          (id, container_name, runner_id, mode, image, submission_id, testcase_id, status,
           attempt, dispatched_at, accepted_at)
        values (${jobId}, ${jobId}, ${runnerId}, 'submission', '', ${id}, 1, 'running',
          3, now() - interval '1 minute', now() - interval '1 minute')`
      await tx`
        update easyshell_submission_testcase_queue
        set claimed_by = ${jobId}, claimed_at = now(), attempts = 3
        where submission_id = ${id}`
    })

    // The real coordinator notices that the runner is gone.
    const queued = async () => {
      const [found] = await sql<Array<{ status: string; error: string }>>`
        select status, last_error as error from easyshell_submission_testcase_queue
        where submission_id = ${id}`
      return found!
    }
    await expect
      .poll(async () => (await queued()).status, { timeout: 60_000 })
      .toBe("failed")
    expect((await queued()).error).toBe(`runner ${runnerId} is stale`)
    return { id, queued }
  }

  test("doesn't cost points, even if the power is off for 10 minutes", async ({
    page,
  }) => {
    test.setTimeout(150_000)
    const exam = await startExam({ startedMinutesAgo: 60, endsInMinutes: -12 })
    const { id, queued } = await losePower(
      exam,
      sql`now() - interval '13 minutes'`,
    )
    await page.goto(exam.url)
    await expect(badge(page)).toHaveText("BEING GRADED")
    await expect(row(page, TASK_1)).toContainText("Being graded")

    // Two minutes later, the coordinator has it graded again.
    await sql`
      update easyshell_submission_testcase_queue set updated_at = now() - interval '3 minutes'
      where submission_id = ${id}`
    await expect
      .poll(async () => (await queued()).status, { timeout: 45_000 })
      .not.toBe("failed")
    await expect(badge(page)).toHaveText("BEING GRADED")
    await endTestcases(id, "passed")
    await expect(score(page)).toHaveText("10 / 20")
  })

  test("leaves the task out if it never comes back", async ({ page }) => {
    test.setTimeout(100_000)
    const exam = await startExam({ startedMinutesAgo: 60, endsInMinutes: -12 })
    await losePower(exam, sql`now() - interval '40 minutes'`)
    await runOutOfTime(exam, 31)
    await page.goto(exam.url)
    await expect(row(page, TASK_1)).toContainText("Left out of your score")
    await expect(score(page)).toHaveText("0 / 10")
  })
})

test("a final score never changes", async ({ page }) => {
  const at = sql`now() - interval '32 minutes'`
  const times = { startedMinutesAgo: 90, endsInMinutes: -31 }
  const exam = await startExam(times)
  const wrong = await storeAnswer(TASK_1.problemId, "wrong", { exam, at })
  const ungraded = await storeAnswer(TASK_2.problemId, "failed", { exam, at })
  await page.goto(exam.url)
  await expect(score(page)).toHaveText("0 / 10")

  // An exam that an older website ended.
  const older = await startExam(times)
  await sql`
    update easyshell_exam_attempt set status = 'completed', submitted_at = expires_at,
      max_score = 20, domain_scores = '[]' where id = ${older.id}`

  await endTestcases(wrong, "passed")
  await endTestcases(ungraded, "passed")
  await page.reload()
  await expect(score(page)).toHaveText("0 / 10")
  await page.goto(older.url)
  await expect(badge(page)).toHaveText("FAIL")
  await expect(score(page)).toHaveText("0 / 20")
})

test("an exam waits for a live check that was running when it ended", async ({
  page,
}) => {
  const exam = await startExam({ endsInMinutes: 0 })
  await sql`
    insert into easyshell_verification (id, identifier, value, expires_at)
    values ('live-check', ${`live-eval-lock:${userId}`}, ${String(exam.questionIds[0])},
      now() + interval '2 minutes')`
  await page.goto(exam.url)
  await expect(badge(page)).toHaveText("BEING GRADED")
  await expect(row(page, TASK_1)).toContainText("Being graded")

  const id = await storeAnswer(TASK_1.problemId, "wrong", { exam })
  await sql`
    update easyshell_submission_testcase
    set verification_result = '{"passed": false, "score": 3, "max_score": 5, "checks": []}'
    where submission_id = ${id}`
  await sql`delete from easyshell_verification where id = 'live-check'`
  await expect(row(page, TASK_1)).toContainText("Partial Credit")
  await expect(score(page)).toHaveText("6 / 20")
})
