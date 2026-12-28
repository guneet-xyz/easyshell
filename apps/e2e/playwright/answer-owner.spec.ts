// What happens to a typed answer when the user changes. The next person using the
// browser must never see it.

import { createHash, randomInt, randomUUID } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test, type Page } from "@playwright/test"
import postgres from "postgres"

const PROBLEM = "/problems/say-hello?tab=submissions"

let websiteUrl: string
let sql: postgres.Sql
let first: string
let second: string

test.beforeAll(() => {
  const state = JSON.parse(
    fs.readFileSync(
      path.join(os.tmpdir(), "easyshell-e2e-browser-state.json"),
      "utf8",
    ),
  ) as { websiteUrl: string; databaseUrl: string }
  websiteUrl = state.websiteUrl
  sql = postgres(state.databaseUrl, { max: 1 })
})

test.beforeEach(async ({ context }) => {
  first = `first-${randomUUID()}@example.com`
  second = `second-${randomUUID()}@example.com`
  // Sign-ins are limited per address.
  const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
  await context.setExtraHTTPHeaders({ "x-forwarded-for": ip })
})

test.afterAll(async () => {
  await sql.end()
})

const answerBox = (page: Page) =>
  page.getByRole("textbox", { name: "Shell command submission" })
const examBox = (page: Page) => page.getByTestId("exam-script-input")
const attempts = (page: Page) => page.getByRole("link", { name: /^Attempt #/ })
const guestBanner = (page: Page) => page.getByText(/^Guest session/)

async function openProblem(page: Page) {
  await page.goto(websiteUrl + PROBLEM)
  await expect(answerBox(page)).toBeVisible()
}

/** Opens a sign-in link, as if it had been emailed. */
async function signIn(page: Page, email: string, callback = PROBLEM) {
  const token = randomUUID()
  const hash = createHash("sha256").update(token).digest("base64url")
  await sql`
    insert into easyshell_verification (id, identifier, value, expires_at)
    values (${token}, ${`magic-link:${hash}`},
      ${JSON.stringify({ type: "magic-link", email })}, now() + interval '5 minutes')`
  const query = new URLSearchParams({ token, callbackURL: callback })
  await page.goto(`${websiteUrl}/api/auth/magic-link/verify?${query}`)
  await expect(page).toHaveURL(websiteUrl + callback)
}

async function startGuestSession(page: Page) {
  const response = await page.request.post(
    `${websiteUrl}/api/auth/sign-in/anonymous`,
    { headers: { origin: websiteUrl }, data: {} },
  )
  expect(response.status()).toBe(200)
  return ((await response.json()) as { user: { id: string } }).user.id
}

async function logOut(page: Page) {
  await page.goto(`${websiteUrl}/logout`)
  await page.getByRole("button", { name: "Log Out" }).click()
  await expect(page).toHaveURL(`${websiteUrl}/`)
}

async function getUserId(email: string) {
  const [user] = await sql<Array<{ id: string }>>`
    select id from easyshell_user where email = ${email}`
  return user!.id
}

async function endLogin(userId: string) {
  await sql`delete from easyshell_session where user_id = ${userId}`
}

/** While a submission is running, the page keeps refreshing its list. */
async function addRunningSubmission(userId: string) {
  const [submission] = await sql<Array<{ id: number }>>`
    insert into easyshell_submissions (user_id, problem_id, input)
    values (${userId}, 1, 'true') returning id`
  await sql`
    insert into easyshell_submission_testcase_queue (submission_id, testcase_id, status)
    values (${submission!.id}, 1, 'running')`
}

async function startExam(userId: string) {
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
  return `/exams/${attempt!.id}`
}

/**
 * Looks at a tab again until its menu shows `user`. The menu doesn't check who is
 * signed in within 5 seconds of its last check.
 */
async function returnTo(page: Page, user: RegExp) {
  await expect(async () => {
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    )
    await expect(page.getByRole("banner").getByText(user).first()).toBeVisible({
      timeout: 1_000,
    })
  }).toPass({ timeout: 15_000 })
}

for (const user of ["account", "guest"] as const) {
  test(`an answer comes back after a reload for the same ${user}`, async ({
    page,
  }) => {
    if (user === "account") await signIn(page, first)
    else await startGuestSession(page)
    await openProblem(page)
    await answerBox(page).fill("echo same")
    await page.reload()
    await expect(answerBox(page)).toHaveValue("echo same")
  })
}

test("an answer stays on the page when a guest signs in from another tab", async ({
  page,
  context,
}) => {
  await addRunningSubmission(await startGuestSession(page))
  await openProblem(page)
  await answerBox(page).fill("echo open")
  const otherTab = await context.newPage()
  await signIn(otherTab, first)
  // The page learns about the account while this is typed.
  await answerBox(page).press("End")
  await answerBox(page).pressSequentially(" page that is still being typed", {
    delay: 50,
  })
  await expect(guestBanner(page)).toBeHidden()
  const answer = "echo open page that is still being typed"
  await expect(answerBox(page)).toHaveValue(answer)
  await page.reload()
  await expect(answerBox(page)).toHaveValue(answer)

  await logOut(otherTab)
  await signIn(otherTab, second)
  await page.reload()
  await expect(answerBox(page)).toHaveValue("")
})

test("an answer stays on the page when its login ends, but isn't saved", async ({
  page,
}) => {
  await signIn(page, first)
  const userId = await getUserId(first)
  await addRunningSubmission(userId)
  await openProblem(page)
  await answerBox(page).fill("echo ended")
  await endLogin(userId)
  await expect(attempts(page)).toHaveCount(0)
  await expect(answerBox(page)).toHaveValue("echo ended")
  await answerBox(page).press("End")
  await answerBox(page).pressSequentially(" later")
  await expect(answerBox(page)).toHaveValue("echo ended later")

  await page.reload()
  await expect(answerBox(page)).toBeVisible()
  await expect(answerBox(page)).toHaveValue("")
  await signIn(page, second)
  await expect(answerBox(page)).toHaveValue("")
  await logOut(page)
  await signIn(page, first)
  await expect(answerBox(page)).toHaveValue("echo ended")
})

test("an open page empties when a different account has signed in", async ({
  page,
  context,
}) => {
  await signIn(page, first)
  await addRunningSubmission(await getUserId(first))
  await openProblem(page)
  await answerBox(page).fill("echo private")
  // Offline, the page can't notice that its account logged out.
  await page.route("**/problems/**", (route) => route.abort())
  const otherTab = await context.newPage()
  await logOut(otherTab)
  await signIn(otherTab, second)
  await page.unroute("**/problems/**")
  await expect(answerBox(page)).toHaveValue("")
  await page.reload()
  await expect(answerBox(page)).toHaveValue("")
  await signIn(page, first)
  await expect(answerBox(page)).toHaveValue("echo private")
})

test("what the next person types in an open page isn't saved for the account that left it", async ({
  page,
  context,
}) => {
  await signIn(page, first)
  await answerBox(page).fill("echo first")
  const otherTab = await context.newPage()
  await logOut(otherTab)
  await signIn(otherTab, second)

  let refreshes = 0
  let answerRefresh = () => {}
  const held = new Promise<void>((resolve) => (answerRefresh = resolve))
  await page.route("**/problems/**", async (route) => {
    if (route.request().headers()["next-action"]) {
      refreshes++
      await held
    }
    await route.continue()
  })
  await returnTo(page, /^second-/)
  await answerBox(page).press("End")
  await answerBox(page).pressSequentially(" too early", { delay: 100 })
  answerRefresh()
  await expect(answerBox(page)).toHaveValue("")
  await answerBox(page).fill("echo second")
  await page.waitForTimeout(1_000)
  expect(refreshes).toBe(1)
  await page.reload()
  await expect(answerBox(page)).toHaveValue("echo second")

  await logOut(page)
  await signIn(page, first)
  await expect(answerBox(page)).toHaveValue("echo first")
})

test("a page loaded while signed out never shows an earlier answer", async ({
  page,
}) => {
  await openProblem(page)
  await answerBox(page).fill("echo signed out")
  await page.reload()
  await expect(answerBox(page)).toHaveValue("")
  await answerBox(page).fill("echo signed out")

  await signIn(page, first)
  await logOut(page)
  await openProblem(page)
  await expect(answerBox(page)).toHaveValue("")
  await startGuestSession(page)
  await openProblem(page)
  await expect(answerBox(page)).toHaveValue("")
})

for (const from of ["signed out", "guest"] as const) {
  test(`an answer typed as ${from} isn't carried over by signing in`, async ({
    page,
  }) => {
    if (from === "guest") await startGuestSession(page)
    await openProblem(page)
    await answerBox(page).fill("echo before")
    await signIn(page, first)
    await expect(answerBox(page)).toHaveValue("")
  })
}

test("the next person using the tab never sees an account's answer", async ({
  page,
}) => {
  await signIn(page, first)
  await answerBox(page).fill("echo private")
  await logOut(page)
  await openProblem(page)
  await expect(answerBox(page)).toHaveValue("")
  // The browser's own history doesn't bring it back either.
  await page.goBack()
  await page.goBack()
  await page.goBack()
  await expect(answerBox(page)).toBeVisible()
  await expect(answerBox(page)).toHaveValue("")

  await startGuestSession(page)
  await openProblem(page)
  await expect(guestBanner(page)).toBeVisible()
  await expect(answerBox(page)).toHaveValue("")
  await signIn(page, second)
  await expect(answerBox(page)).toHaveValue("")
  await logOut(page)
  await signIn(page, first)
  await expect(answerBox(page)).toHaveValue("echo private")
})

test("an exam answer stays on the page when the login ends, and comes back for its account only", async ({
  page,
}) => {
  await signIn(page, first)
  const userId = await getUserId(first)
  const exam = await startExam(userId)
  await page.goto(websiteUrl + exam)
  await examBox(page).fill("echo exam")
  await endLogin(userId)
  await page.getByTestId("exam-script-submit-btn").click()
  await expect(page.getByText("Failed to submit command")).toBeVisible()
  await expect(examBox(page)).toHaveValue("echo exam")

  await page.reload()
  await expect(page.getByRole("link", { name: "Sign in" }).last()).toBeVisible()
  await expect(examBox(page)).toHaveCount(0)
  await signIn(page, second, exam)
  await expect(examBox(page)).toHaveCount(0)
  await logOut(page)
  await signIn(page, first, exam)
  await expect(examBox(page)).toHaveValue("echo exam")
})

test("a guest's exam answer isn't carried over by signing in, but the exam is", async ({
  page,
}) => {
  const exam = await startExam(await startGuestSession(page))
  await page.goto(websiteUrl + exam)
  await examBox(page).fill("echo exam")
  await signIn(page, first, exam)
  await expect(examBox(page)).toBeVisible()
  await expect(examBox(page)).toHaveValue("")
})

test("an account's open exam stays when another account signs in from another tab", async ({
  page,
  context,
}) => {
  await signIn(page, first)
  const exam = await startExam(await getUserId(first))
  await page.goto(websiteUrl + exam)
  await examBox(page).fill("echo exam")
  const otherTab = await context.newPage()
  await logOut(otherTab)
  await signIn(otherTab, second)
  await returnTo(page, /^second-/)
  // Enough time to refresh the page, which would show "Not Found".
  await page.waitForTimeout(1_000)
  await examBox(page).click({ force: true })
  await page.keyboard.type(" by the next person")
  await expect(examBox(page)).toHaveValue("echo exam")

  await logOut(otherTab)
  await signIn(otherTab, first)
  await returnTo(page, /^first-/)
  await expect(examBox(page)).toHaveValue("echo exam")
  await page.reload()
  await expect(examBox(page)).toHaveValue("echo exam")
  await page.getByTestId("exam-script-submit-btn").click()
  await expect(page.getByText("Grading...")).toBeVisible()
  const submissions = await sql`
    select input from easyshell_submissions where user_id = ${await getUserId(first)}`
  expect(submissions).toEqual([{ input: "echo exam" }])
})

test("a guest's open exam moves to the account that signs in from another tab", async ({
  page,
  context,
}) => {
  const exam = await startExam(await startGuestSession(page))
  await page.goto(websiteUrl + exam)
  await examBox(page).fill("echo exam")
  const otherTab = await context.newPage()
  await signIn(otherTab, first)
  await returnTo(page, /^first-/)
  await expect(examBox(page)).toBeEnabled()
  const userId = await getUserId(first)
  await expect
    .poll(() => page.evaluate(() => Object.keys(sessionStorage).join()))
    .toContain(`${userId}:exam-`)
  await page.reload()
  await expect(examBox(page)).toHaveValue("echo exam")
})
