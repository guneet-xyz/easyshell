// What a page waiting for a result does when it can't ask the website for it.
// No runner is connected, so a submission stays pending until `storePass`.

import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test, type Page } from "@playwright/test"
import postgres from "postgres"

const PROBLEM_PATH = "/problems/say-hello"

let websiteUrl: string
let sql: postgres.Sql
let userId: string
let signedIn: Awaited<
  ReturnType<import("@playwright/test").APIRequestContext["storageState"]>
>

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
  const response = await request.post(
    `${websiteUrl}/api/auth/sign-in/anonymous`,
    { headers: { origin: websiteUrl }, data: {} },
  )
  expect(response.status()).toBe(200)
  userId = ((await response.json()) as { user: { id: string } }).user.id
  signedIn = await request.storageState()
  await request.dispose()
})

test.afterAll(async () => {
  await sql.end()
})

test.beforeEach(async ({ context }) => {
  // The page waits up to 15 seconds before it gives up.
  test.setTimeout(60_000)
  await context.addCookies(signedIn.cookies)
})

async function storePass(submissionId: number) {
  await sql`
    insert into easyshell_submission_testcase
      (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
    values (${submissionId}, 1, '', '', 0, now(), now(), true)`
  await sql`
    update easyshell_submission_testcase_queue set status = 'finished'
    where submission_id = ${submissionId}`
}

/** Opens a submission that is still running, and counts what the page does. */
async function openRunningSubmission(page: Page) {
  const [submission] = await sql<Array<{ id: number }>>`
    insert into easyshell_submissions (user_id, problem_id, input)
    values (${userId}, 1, 'true') returning id`
  const id = submission!.id
  await sql`
    insert into easyshell_submission_testcase_queue (submission_id, testcase_id, status)
    values (${id}, 1, 'pending')`

  const seen = { pageLoads: 0, checks: 0, pageErrors: [] as string[] }
  page.on("request", (request) => {
    if (request.isNavigationRequest()) seen.pageLoads++
    if (request.headers()["next-action"]) seen.checks++
  })
  page.on("pageerror", (error) => seen.pageErrors.push(error.message))

  await page.goto(
    `${websiteUrl}${PROBLEM_PATH}?tab=submissions&submission=${id}`,
  )
  await expect(verdict(page)).toContainText("Running")
  return { id, seen }
}

/**
 * Answers like a website that was updated after this page loaded. With
 * `untilReload`, the next page load gets the new website.
 */
async function updateWebsite(page: Page, { untilReload = true } = {}) {
  let outdated = true
  await page.route(
    (url) => url.pathname === PROBLEM_PATH,
    async (route) => {
      const request = route.request()
      if (request.isNavigationRequest() && untilReload) outdated = false
      if (!request.headers()["next-action"] || !outdated) {
        return route.continue()
      }
      await route.fulfill({
        status: 409,
        headers: { "x-nextjs-action-not-found": "1" },
        contentType: "text/plain",
        body: "Server action not found.",
      })
    },
  )
}

const verdict = (page: Page) => page.getByTestId("submission-verdict-bar")
const notice = (page: Page) => page.getByTestId("submission-result-notice")

async function expectNotice(page: Page, title: string) {
  await expect(notice(page)).toContainText(title, { timeout: 30_000 })
  await expect(notice(page)).toHaveRole("alert")
  await expect(notice(page)).not.toContainText(/fail/i)
  await expect(verdict(page)).toBeHidden()
  await expect(page.getByText(/^(Running|Pending)/)).toHaveCount(0)
}

test("a dropped connection doesn't stop the page from showing the result", async ({
  page,
}) => {
  const { id, seen } = await openRunningSubmission(page)

  let dropped = 0
  await page.route(
    (url) => url.pathname === PROBLEM_PATH,
    async (route) => {
      if (!route.request().headers()["next-action"] || dropped === 3) {
        return route.continue()
      }
      dropped++
      await route.abort("connectionfailed")
    },
  )
  await storePass(id)

  await expect(verdict(page)).toContainText("Passed", { timeout: 20_000 })
  expect(dropped).toBe(3)
  expect(seen.pageLoads).toBe(1)
  expect(seen.pageErrors).toEqual([])
})

test("a page left open while the website is updated reloads once and shows the result", async ({
  page,
}) => {
  const { id, seen } = await openRunningSubmission(page)
  await updateWebsite(page)
  await storePass(id)

  await expect(verdict(page)).toContainText("Passed", { timeout: 20_000 })
  expect(seen.pageLoads).toBe(2)
  expect(seen.pageErrors).toEqual([])
})

test("a page that is still out of date after reloading asks the learner to reload", async ({
  page,
}) => {
  const { seen } = await openRunningSubmission(page)
  await updateWebsite(page, { untilReload: false })

  await expectNotice(page, "easyshell was just updated")
  expect(seen.pageLoads).toBe(2)

  // It has stopped asking, and doesn't reload again.
  const { checks } = seen
  await page.waitForTimeout(3_000)
  expect(seen).toEqual({ pageLoads: 2, checks, pageErrors: [] })
})

test("an unsent bug report isn't lost when the website is updated", async ({
  page,
}) => {
  const { id, seen } = await openRunningSubmission(page)
  const draft = page.getByRole("dialog").getByRole("textbox").first()
  await page.getByTestId("navbar-report-bug-btn").click()
  await draft.fill("My draft")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeHidden()

  await updateWebsite(page)
  await storePass(id)
  await expectNotice(page, "easyshell was just updated")
  expect(seen.pageLoads).toBe(1)
  await page.getByTestId("navbar-report-bug-btn").click()
  await expect(draft).toHaveValue("My draft")
  await page.keyboard.press("Escape")

  await notice(page).getByRole("button", { name: "Reload page" }).click()
  await expect(verdict(page)).toContainText("Passed")
  expect(seen.pageErrors).toEqual([])
})

test("a learner whose login expired is asked to sign in again", async ({
  page,
  context,
}) => {
  const { id, seen } = await openRunningSubmission(page)
  await context.clearCookies()
  await storePass(id)

  await expectNotice(page, "You're signed out")
  expect(seen.pageLoads).toBe(1)
  expect(seen.pageErrors).toEqual([])
  await notice(page).getByRole("link", { name: "Sign in" }).click()
  await expect(page).toHaveURL(/\/login\?callback=\/problems\/say-hello$/)
})

test("a result that can't be loaded offers a reload", async ({ page }) => {
  await page.goto(
    `${websiteUrl}${PROBLEM_PATH}?tab=submissions&submission=2000000000`,
  )

  await expectNotice(page, "Couldn't load your result")
  await expect(
    notice(page).getByRole("button", { name: "Reload page" }),
  ).toBeVisible()
})
