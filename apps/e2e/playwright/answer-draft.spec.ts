// What happens to an answer that was typed but not submitted. See also
// `answer-owner.spec.ts`, for when the user changes.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test, type Cookie, type Page } from "@playwright/test"
import postgres from "postgres"

let websiteUrl: string
let sql: postgres.Sql
let userId: string
let user: Cookie[]

test.beforeAll(async ({ playwright }) => {
  const state = JSON.parse(
    fs.readFileSync(
      path.join(os.tmpdir(), "easyshell-e2e-browser-state.json"),
      "utf8",
    ),
  ) as { websiteUrl: string; updatedWebsiteUrl: string; databaseUrl: string }
  websiteUrl = state.websiteUrl
  sql = postgres(state.databaseUrl, { max: 1 })

  // Each website limits sign-ins, and a test below needs one on `websiteUrl`.
  const request = await playwright.request.newContext()
  const response = await request.post(
    `${state.updatedWebsiteUrl}/api/auth/sign-in/anonymous`,
    { headers: { origin: state.updatedWebsiteUrl }, data: {} },
  )
  expect(response.status()).toBe(200)
  userId = ((await response.json()) as { user: { id: string } }).user.id
  user = (await request.storageState()).cookies
  await request.dispose()
})

test.afterAll(async () => {
  await sql.end()
})

const answerBox = (page: Page) =>
  page.getByRole("textbox", { name: "Shell command submission" })

async function openSubmissions(page: Page, problem = "say-hello") {
  await page.goto(`${websiteUrl}/problems/${problem}?tab=submissions`)
  await expect(answerBox(page)).toBeVisible()
}

test("an answer survives a reload until it is submitted", async ({
  page,
  context,
}) => {
  await context.addCookies(user)
  await openSubmissions(page)
  // The longest answer that can be submitted.
  const answer = "echo 'é✓'\n".padEnd(10_000, "# long answer\n")
  await answerBox(page).fill(answer)
  await page.reload()
  await expect(answerBox(page)).toHaveValue(answer)

  const otherTab = await context.newPage()
  await openSubmissions(otherTab)
  await expect(answerBox(otherTab)).toHaveValue("")
  await answerBox(otherTab).fill("echo other tab")
  await openSubmissions(page, "count-lines")
  await expect(answerBox(page)).toHaveValue("")

  await openSubmissions(page)
  await expect(answerBox(page)).toHaveValue(answer)
  await page.getByRole("button", { name: "Submit", exact: true }).click()
  await expect(page).toHaveURL(/submission=\d+/)
  await page.getByRole("link", { name: "Back" }).click()
  await expect(answerBox(page)).toHaveValue("")
  await page.reload()
  await expect(answerBox(page)).toHaveValue("")
  await otherTab.reload()
  await expect(answerBox(otherTab)).toHaveValue("echo other tab")
})

test("an answer typed while signed out is kept by the guest session that submitting starts", async ({
  page,
}) => {
  await openSubmissions(page)
  await answerBox(page).fill("echo guest")

  // The guest session starts, but the answer never reaches the website.
  await page.route("**/problems/say-hello*", (route) =>
    route.request().postData()?.includes("echo guest")
      ? route.abort()
      : route.continue(),
  )
  await page.getByRole("button", { name: "Submit", exact: true }).click()
  await expect(page.getByText("Failed to submit command")).toBeVisible()
  await expect(page.getByText(/^Guest session/)).toBeVisible()
  await expect(answerBox(page)).toHaveValue("echo guest")
  await page.reload()
  await expect(page.getByText(/^Guest session/)).toBeVisible()
  await expect(answerBox(page)).toHaveValue("echo guest")
})

test("the browser asks before leaving a page whose answer it can't save", async ({
  page,
  context,
}) => {
  await context.addCookies(user)
  await page.addInitScript(() => {
    const blocked = () => {
      throw new DOMException("Blocked", "SecurityError")
    }
    Storage.prototype.getItem = blocked
    Storage.prototype.setItem = blocked
  })
  await openSubmissions(page)
  await answerBox(page).pressSequentially("echo unsaved")

  const asked = page.waitForEvent("dialog")
  await page.evaluate(() => setTimeout(() => window.location.reload()))
  const dialog = await asked
  expect(dialog.type()).toBe("beforeunload")
  await dialog.dismiss()
  await expect(answerBox(page)).toHaveValue("echo unsaved")
})

async function startExam() {
  const [attempt] = await sql<Array<{ id: number }>>`
    insert into easyshell_exam_attempt
      (user_id, exam_slug, track_slug, title, duration_seconds, started_at, expires_at)
    values (${userId}, 'lfcs-quick-mock', 'lfcs', 'Exam', 3600, now(), now() + interval '1 hour')
    returning id`
  await sql`
    insert into easyshell_exam_attempt_question
      (attempt_id, position, problem_id, problem_slug, domain_slug, domain_title, weight, max_points)
    values
      (${attempt!.id}, 1, 1, 'say-hello', 'essential-commands', 'Essential Commands', 10, 10),
      (${attempt!.id}, 2, 3, 'find-that-file', 'essential-commands', 'Essential Commands', 10, 10)`
  return `${websiteUrl}/exams/${attempt!.id}`
}

/** Ends the submission of `input`, as a wrong answer or without a grade. */
async function endSubmission(input: string, status: "finished" | "failed") {
  let queued: Array<{ submission_id: number; testcase_id: number }> = []
  await expect(async () => {
    queued = await sql`
      update easyshell_submission_testcase_queue set status = 'running'
      where submission_id in (select id from easyshell_submissions where input = ${input})
      returning submission_id, testcase_id`
    expect(queued.length).toBeGreaterThan(0)
  }).toPass()
  for (const { submission_id, testcase_id } of queued) {
    await sql`
      insert into easyshell_submission_testcase
        (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
      values (${submission_id}, ${testcase_id}, '', '', 0, now(), now(), false)`
  }
  await sql`
    update easyshell_submission_testcase_queue set status = ${status}
    where submission_id = ${queued[0]!.submission_id}`
}

test("an exam answer survives a reload until it is graded, and stays with its exam and task", async ({
  page,
  context,
}) => {
  await context.addCookies(user)
  const examBox = page.getByTestId("exam-script-input")
  const submit = page.getByTestId("exam-script-submit-btn")
  const exam = await startExam()
  await page.goto(exam)
  await examBox.fill("echo not graded")
  await page.reload()
  await expect(examBox).toHaveValue("echo not graded")

  await page.getByTestId("exam-question-nav-2").click()
  await expect(examBox).toHaveValue("")
  await page.goto(await startExam())
  await expect(examBox).toHaveValue("")

  await page.goto(exam)
  await submit.click()
  await endSubmission("echo not graded", "failed")
  await expect(page.getByText("or you can submit it again.")).toBeInViewport()
  await expect(examBox).toHaveValue("echo not graded")
  await page.reload()
  await expect(examBox).toHaveValue("echo not graded")

  await examBox.fill("echo wrong")
  await submit.click()
  await endSubmission("echo wrong", "finished")
  await expect(page.getByText(/^0 \/ \d+ testcases passed/)).toBeVisible()
  await expect(examBox).toHaveValue("echo wrong")
  await page.reload()
  await expect(submit).toBeEnabled()
  await expect(examBox).toHaveValue("")
})
