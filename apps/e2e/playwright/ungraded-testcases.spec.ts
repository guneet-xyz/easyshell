// How submissions with testcases that couldn't be graded are shown, and retried.
// The rows are inserted directly, as no runner is connected.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test"
import postgres from "postgres"

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>
type Outcome = "passed" | "wrong" | "not graded" | "running"

const PROBLEM = { id: 3, path: "/problems/find-that-file" }
const REASSURANCE = "This doesn't mean your answer is wrong."

let websiteUrl: string
let sql: postgres.Sql
let userId: string
let signedIn: StorageState

// One guest account for every test, as guest sign-ins are rate limited.
test.beforeAll(async ({ playwright }) => {
  const state = JSON.parse(
    fs.readFileSync(
      path.join(os.tmpdir(), "easyshell-e2e-browser-state.json"),
      "utf8",
    ),
  ) as { websiteUrl: string; databaseUrl: string }
  websiteUrl = state.websiteUrl
  sql = postgres(state.databaseUrl, { max: 1 })

  const request = await playwright.request.newContext()
  await expect(async () => {
    const response = await request.post(
      `${websiteUrl}/api/auth/sign-in/anonymous`,
      { headers: { origin: websiteUrl }, data: {} },
    )
    expect(response.status()).toBe(200)
    userId = ((await response.json()) as { user: { id: string } }).user.id
  }).toPass({ intervals: [3_000], timeout: 25_000 })
  signedIn = await request.storageState()
  await request.dispose()
})

test.beforeEach(async ({ context }) => {
  await context.addCookies(signedIn.cookies)
  await sql`delete from easyshell_exam_attempt where user_id = ${userId}`
  const submissions = sql`
    select id from easyshell_submissions where user_id = ${userId}`
  await sql`delete from easyshell_submission_testcase where submission_id in (${submissions})`
  await sql`delete from easyshell_submission_testcase_queue where submission_id in (${submissions})`
  await sql`delete from easyshell_submissions where user_id = ${userId}`
})

test.afterAll(async () => {
  await sql.end()
})

async function finishTestcase(
  submissionId: number,
  testcaseId: number,
  outcome: Outcome,
) {
  await sql`
    insert into easyshell_submission_testcase
      (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
    values (${submissionId}, ${testcaseId}, '', '', 0, now(), now(), ${outcome === "passed"})`
  await sql`
    update easyshell_submission_testcase_queue
    set status = ${outcome === "not graded" ? "failed" : "finished"}
    where submission_id = ${submissionId} and testcase_id = ${testcaseId}`
}

async function submit(outcomes: Outcome[]): Promise<number> {
  const [submission] = await sql<Array<{ id: number }>>`
    insert into easyshell_submissions (user_id, problem_id, input)
    values (${userId}, ${PROBLEM.id}, 'true') returning id`
  const id = submission!.id
  for (const [i, outcome] of outcomes.entries()) {
    await sql`
      insert into easyshell_submission_testcase_queue (submission_id, testcase_id, status)
      values (${id}, ${i + 1}, 'running')`
    if (outcome !== "running") await finishTestcase(id, i + 1, outcome)
  }
  return id
}

const openSubmission = (page: Page, id: number) =>
  page.goto(`${websiteUrl}${PROBLEM.path}?tab=submissions&submission=${id}`)

const verdict = (page: Page) => page.getByTestId("submission-verdict-bar")
const notice = (page: Page) => page.getByTestId("not-graded-notice")
const retry = (page: Page, testcaseId: number) =>
  page.getByTestId(`retry-testcase-btn-${testcaseId}`)

/** Tabs from the button above the testcases until `isFocused`. */
async function tabTo(page: Page, isFocused: () => Promise<boolean>) {
  await page.getByRole("button", { name: "Copy submitted command" }).focus()
  for (let i = 0; i < 10 && !(await isFocused()); i++) {
    await page.keyboard.press("Tab")
  }
  expect(await isFocused()).toBe(true)
}

test("past attempts tell an ungraded one from a wrong one", async ({
  page,
}) => {
  await submit(["wrong", "wrong"])
  await submit(["passed", "not graded"])
  await submit(["passed", "wrong", "not graded"])
  await submit(["passed", "passed"])
  await page.goto(`${websiteUrl}${PROBLEM.path}?tab=submissions`)

  const attempt = (number: number) =>
    page.getByRole("link", { name: `Attempt #${number}` })
  await expect(attempt(1)).toContainText("Failed")
  await expect(attempt(1)).toContainText("0/2 passed")
  await expect(attempt(1)).not.toContainText(/not graded/i)
  await expect(attempt(2)).toContainText("Not graded")
  await expect(attempt(2)).toContainText("1/2 passed · 1 not graded")
  await expect(attempt(2)).not.toContainText("Failed")
  await expect(attempt(3)).toContainText("Failed")
  await expect(attempt(3)).toContainText("1/3 passed · 1 not graded")
  await expect(attempt(4)).toContainText("Passed")
})

test("a submission that is only ungraded isn't called wrong", async ({
  page,
}) => {
  const id = await submit(["passed", "not graded", "not graded"])
  await openSubmission(page, id)

  await expect(verdict(page)).toContainText("Not graded · 1/3 testcases passed")
  await expect(notice(page)).toContainText("2 testcases couldn't be graded")
  await expect(notice(page)).toContainText(REASSURANCE)
  await expect(page.getByText("Wrong answer")).toBeHidden()
  await expect(retry(page, 2)).toHaveAccessibleName("Retry testcase #2")
  await expect(
    page.getByRole("button", { name: "Retry ungraded testcases" }),
  ).toBeVisible()
})

test("a submission with a wrong and an ungraded testcase says so", async ({
  page,
}) => {
  const id = await submit(["passed", "wrong", "not graded"])
  await openSubmission(page, id)

  await expect(verdict(page)).toContainText(
    "Failed · 1/3 testcases passed · 1 not graded",
  )
  await expect(notice(page)).toContainText("1 testcase couldn't be graded")
  await expect(notice(page)).toContainText(
    "Your answer is wrong for 1 other testcase",
  )
  await expect(notice(page)).not.toContainText(REASSURANCE)

  await page.getByText("Testcase #3").click()
  await expect(page.getByRole("heading", { name: "Testcase #3" })).toBeVisible()
  await expect(page.getByText("Not graded", { exact: true })).toBeVisible()
  await expect(notice(page)).toContainText(
    "Your answer is wrong for 1 other testcase",
  )
  await expect(notice(page)).not.toContainText(REASSURANCE)

  await page.getByRole("link", { name: "Back" }).click()
  await page.getByText("Testcase #2").click()
  await expect(page.getByRole("heading", { name: "Testcase #2" })).toBeVisible()
  await expect(page.getByText("Wrong answer")).toBeVisible()
  await expect(notice(page)).toBeHidden()
})

for (const key of ["Enter", "Space"]) {
  test(`${key} on Retry runs the testcase again`, async ({ page }) => {
    const id = await submit(["passed", "not graded", "not graded"])
    await openSubmission(page, id)
    await expect(notice(page)).toBeVisible()

    const withoutFocus = await retry(page, 2).evaluate(
      (button) => getComputedStyle(button).boxShadow,
    )
    await tabTo(page, () =>
      retry(page, 2).evaluate((button) => button === document.activeElement),
    )
    await expect(retry(page, 2)).not.toHaveCSS("box-shadow", withoutFocus)

    await page.keyboard.press(key)
    await expect(verdict(page)).toContainText("Running")
    expect(new URL(page.url()).searchParams.has("testcase")).toBe(false)
    const statuses = await sql<Array<{ status: string }>>`
      select status from easyshell_submission_testcase_queue
      where submission_id = ${id} order by testcase_id`
    expect(statuses[1]!.status).not.toBe("failed")
    expect(statuses[2]!.status).toBe("failed")
  })
}

test("Enter on the button above the testcases runs every ungraded one again", async ({
  page,
}) => {
  const id = await submit(["wrong", "not graded", "not graded"])
  await openSubmission(page, id)
  const retryAll = page.getByTestId("retry-all-failed-btn")
  await tabTo(page, () =>
    retryAll.evaluate((button) => button === document.activeElement),
  )
  await page.keyboard.press("Enter")
  await expect(verdict(page)).toContainText("Running")
  await expect(notice(page)).toBeHidden()
  await expect(retry(page, 1)).toHaveCount(0)
})

test("a testcase can be opened with the keyboard and by clicking anywhere on it", async ({
  page,
}) => {
  const id = await submit(["passed", "not graded"])
  await openSubmission(page, id)
  const testcase = page.getByRole("button", {
    name: "Testcase #2",
    exact: true,
  })
  await expect(testcase).toHaveAccessibleDescription("Not graded")
  await tabTo(page, () =>
    testcase.evaluate((button) => button === document.activeElement),
  )
  await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { name: "Testcase #2" })).toBeVisible()

  await page.getByRole("link", { name: "Back" }).click()
  await expect(testcase).toBeVisible()
  // `force`, as the button that covers the card gets the click.
  await page.getByText("Not graded", { exact: true }).click({ force: true })
  await expect(page.getByRole("heading", { name: "Testcase #2" })).toBeVisible()
})

test("the message is announced and leaves the focus where it was", async ({
  page,
}) => {
  const id = await submit(["running"])
  await openSubmission(page, id)
  await expect(verdict(page)).toContainText("Running")
  const copy = page.getByRole("button", { name: "Copy submitted command" })
  await copy.focus()

  await finishTestcase(id, 1, "not graded")
  await expect(
    page.getByRole("alert").filter({ hasText: REASSURANCE }),
  ).toBeVisible()
  await expect(copy).toBeFocused()
})

test("the profile tells an ungraded submission from a failed one", async ({
  page,
}) => {
  // The website replaces a username of more than 20 characters.
  const username = `ungraded-${Date.now() % 1e6}`
  await sql`update easyshell_user set username = ${username}, is_anonymous = false where id = ${userId}`
  await submit(["passed", "not graded"])
  await submit(["wrong", "not graded"])
  await submit(["passed"])
  await page.goto(`${websiteUrl}/profile/${username}`)

  const card = page.getByRole("region", { name: "Recent Submissions" })
  const rows = card.getByRole("link")
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText("Passed")
  await expect(rows.nth(1)).toContainText("Failed")
  await expect(rows.nth(2)).toContainText("Not graded")

  await card.getByRole("button", { name: "Failed" }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText("Failed")
})

async function startExam(submissionId: number | null, finished: boolean) {
  const [attempt] = await sql<Array<{ id: number }>>`
    insert into easyshell_exam_attempt
      (user_id, exam_slug, track_slug, title, duration_seconds, started_at, expires_at, submitted_at, status, domain_scores)
    values (${userId}, 'lfcs-quick-mock', 'lfcs', 'Exam', 3600, now(), now() + interval '1 hour',
      ${finished ? sql`now()` : null}, ${finished ? "completed" : "in_progress"}, ${finished ? sql`'[]'` : null})
    returning id`
  await sql`
    insert into easyshell_exam_attempt_question
      (attempt_id, position, problem_id, problem_slug, domain_slug, domain_title, weight, submission_id, max_points)
    values (${attempt!.id}, 1, ${PROBLEM.id}, 'find-that-file', 'essential-commands', 'Essential Commands', 10, ${submissionId}, 10)`
  return `${websiteUrl}/exams/${attempt!.id}`
}

/** Waits for the learner's newest submission, then ends it without a grade. */
async function endNewestSubmission(count: number) {
  let ids: number[] = []
  await expect
    .poll(async () => {
      const rows = await sql<Array<{ id: number }>>`
        select s.id from easyshell_submissions s
        where user_id = ${userId} and exists (
          select 1 from easyshell_submission_testcase_queue where submission_id = s.id)
        order by s.id desc`
      ids = rows.map((row) => row.id)
      return ids.length
    })
    .toBe(count)
  await sql`
    insert into easyshell_submission_testcase
      (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
    select submission_id, testcase_id, '', '', -1, now(), now(), false
    from easyshell_submission_testcase_queue where submission_id = ${ids[0]!}
    on conflict do nothing`
  await sql`
    update easyshell_submission_testcase_queue set status = 'failed'
    where submission_id = ${ids[0]!}`
}

for (const [device, options] of Object.entries({
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
})) {
  test.describe(device, () => {
    test.use(options)

    test("an exam answer that couldn't be graded can be submitted again right away", async ({
      page,
    }) => {
      await page.goto(await startExam(null, false))
      await page.getByTestId("exam-script-input").fill("true")
      const button = page.getByTestId("exam-script-submit-btn")
      // At the bottom of the screen, where the message below it is out of view.
      await button.evaluate((element) => element.scrollIntoView(false))
      await button.click()
      await endNewestSubmission(1)

      const message = page.getByText(
        `${REASSURANCE} We'll try again automatically, or you can submit it again.`,
      )
      await expect(message).toBeInViewport({ ratio: 1 })
      await expect(button).toBeEnabled()
      // Long enough for a pop-up to finish sliding in.
      await page.waitForTimeout(1_000)

      const covered = await button.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect()
        let points = 0
        for (let x = 0.05; x < 1; x += 0.1) {
          for (let y = 0.05; y < 1; y += 0.1) {
            const hit = document.elementFromPoint(
              left + x * width,
              top + y * height,
            )
            if (!element.contains(hit)) points++
          }
        }
        return points
      })
      expect(covered, "% of the submit button that is covered").toBe(0)
      await expect(
        page.getByRole("alert").filter({ hasText: REASSURANCE }),
      ).toContainText("Not graded")

      const { x, y, width, height } = (await button.boundingBox())!
      await page.mouse.click(x + width / 2, y + height / 2)
      await endNewestSubmission(2)
      await expect(message).toBeVisible()
    })
  })
}

test("the report of an exam from an older website never calls an answer failed if no testcase was wrong", async ({
  page,
}) => {
  const id = await submit(["passed", "not graded"])
  await page.goto(await startExam(id, true))
  const row = page.getByRole("row").filter({ hasText: "Find That File" })
  await expect(row).toContainText("Not graded")
  await expect(row).toContainText("0 / 10")

  // Retried from the problem page, where it passes.
  await sql`update easyshell_submission_testcase set success = true where submission_id = ${id}`
  await sql`update easyshell_submission_testcase_queue set status = 'finished' where submission_id = ${id}`
  await page.reload()
  await expect(row).toContainText("Not graded")
  await expect(row).toContainText("0 / 10")

  await sql`update easyshell_submission_testcase set success = false where submission_id = ${id}`
  await page.reload()
  await expect(row).toContainText("Failed")
})
