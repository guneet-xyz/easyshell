// What a page waiting for a result does when it can't ask the website for it.
// No runner is connected. Submissions start as `running`, because the coordinator
// keeps claiming `pending` ones and putting them back, which can undo `storePass`.

import fs from "node:fs"
import http from "node:http"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import { expect, test, type Page } from "@playwright/test"
import postgres from "postgres"

const PROBLEM_PATH = "/problems/say-hello"

let websiteUrl: string
let updatedWebsiteUrl: string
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
  ) as { websiteUrl: string; updatedWebsiteUrl: string; databaseUrl: string }
  websiteUrl = state.websiteUrl
  updatedWebsiteUrl = state.updatedWebsiteUrl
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

test.beforeEach(async ({ context, page }) => {
  await context.addCookies(signedIn.cookies)
  // The page waits up to 15 seconds before it gives up or reloads. `eventually`
  // moves its clock forward instead of waiting.
  await page.clock.install()
})

/** Moves the page's clock forward a second at a time until `check` passes. */
async function eventually(page: Page, check: () => Promise<void>) {
  await expect(async () => {
    await page.clock.fastForward(1_000)
    await check()
  }).toPass({ intervals: [100], timeout: 25_000 })
}

/** Gives the page `seconds` to do something that it shouldn't. */
async function letTimePass(page: Page, seconds: number) {
  for (let second = 0; second < seconds; second++) {
    await page.clock.fastForward(1_000)
    await page.waitForTimeout(50)
  }
}

async function storePass(submissionId: number) {
  await sql`
    insert into easyshell_submission_testcase
      (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
    values (${submissionId}, 1, '', '', 0, now(), now(), true)`
  await sql`
    update easyshell_submission_testcase_queue set status = 'finished'
    where submission_id = ${submissionId}`
}

async function createRunningSubmission() {
  const [submission] = await sql<Array<{ id: number }>>`
    insert into easyshell_submissions (user_id, problem_id, input)
    values (${userId}, 1, 'true') returning id`
  const id = submission!.id
  await sql`
    insert into easyshell_submission_testcase_queue (submission_id, testcase_id, status)
    values (${id}, 1, 'running')`
  return id
}

/** Counts what the page does. */
function watch(page: Page) {
  const seen = { pageLoads: 0, checks: 0, pageErrors: [] as string[] }
  page.on("request", (request) => {
    if (request.isNavigationRequest()) seen.pageLoads++
    if (request.headers()["next-action"]) seen.checks++
  })
  page.on("pageerror", (error) => seen.pageErrors.push(error.message))
  return seen
}

async function openRunningSubmission(page: Page, url = websiteUrl) {
  const id = await createRunningSubmission()
  const seen = watch(page)
  await page.goto(`${url}${PROBLEM_PATH}?tab=submissions&submission=${id}`)
  await expect(verdict(page)).toContainText("Running")
  return { id, seen }
}

/**
 * Updates the website under an open page, which the new website then rejects.
 *
 * The old website keeps answering every other request for `overlap` checks, as
 * both run side by side during a rollout. A page loaded in that time gets its
 * scripts from either, and each only has its own. With `newPageIsOld`, pages
 * loaded after the update are rejected too.
 */
async function updateWebsite(
  page: Page,
  { overlap = 0, newPageIsOld = false } = {},
) {
  const update = { rejected: 0, overlapping: overlap > 0 }
  let checks = 0
  let scripts = 0
  let outdated = true
  let mixedPage = false
  await page.route("**/*", async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (request.isNavigationRequest()) {
      mixedPage = update.overlapping
      outdated = newPageIsOld
    }
    if (mixedPage && pathname.startsWith("/_next/static/")) {
      return ++scripts % 2
        ? route.fulfill({ status: 404, body: "" })
        : route.continue()
    }
    if (update.overlapping && request.headers().rsc) {
      // Next.js loads the whole page if a refresh is answered by another build.
      return route.fulfill({ contentType: "text/html", body: "" })
    }
    if (!request.headers()["next-action"]) return route.continue()

    checks++
    update.overlapping = checks < overlap
    if (!outdated || (checks <= overlap && checks % 2 === 0)) {
      return route.continue()
    }
    update.rejected++
    await route.fulfill({
      status: 409,
      headers: { "x-nextjs-action-not-found": "1" },
      contentType: "text/plain",
      body: "Server action not found.",
    })
  })
  return update
}

/**
 * Serves the old website and a real second build of it on one address, as the
 * load balancer does during an update. `isUpdated` picks one for each request.
 */
async function serveBothWebsites(
  isUpdated: (request: http.IncomingMessage) => boolean,
) {
  const sent = { toUpdated: 0 }
  const server = http.createServer((request, response) => {
    const updated = isUpdated(request)
    if (updated) sent.toUpdated++
    const forwarded = http.request(
      new URL(request.url!, updated ? updatedWebsiteUrl : websiteUrl),
      { method: request.method, headers: request.headers },
      (answer) => {
        response.writeHead(answer.statusCode!, answer.headers)
        answer.pipe(response)
      },
    )
    forwarded.on("error", () => response.destroy())
    request.pipe(forwarded)
  })
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  )
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    sent,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

const answerBox = (page: Page) =>
  page.getByRole("textbox", { name: "Shell command submission" })
const latest = (page: Page) =>
  page.getByRole("link", { name: /^Attempt #/ }).first()
const verdict = (page: Page) => page.getByTestId("submission-verdict-bar")
const notice = (page: Page) => page.getByTestId("submission-result-notice")

async function expectPassed(page: Page) {
  await eventually(page, () =>
    expect(verdict(page)).toContainText("Passed", { timeout: 200 }),
  )
}

async function expectNotice(page: Page, title: string) {
  await eventually(page, () =>
    expect(notice(page)).toContainText(title, { timeout: 200 }),
  )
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

  await expectPassed(page)
  expect(dropped).toBe(3)
  expect(seen.pageLoads).toBe(1)
  expect(seen.pageErrors).toEqual([])
})

test("the list still shows the result when one of its requests never gets an answer", async ({
  page,
}) => {
  const id = await createRunningSubmission()
  const seen = watch(page)
  await page.goto(`${websiteUrl}${PROBLEM_PATH}?tab=submissions`)
  await expect(latest(page)).toContainText("Running")
  await answerBox(page).fill("echo typed")

  let unanswered = 0
  await page.route(
    (url) => url.pathname === PROBLEM_PATH,
    async (route) => {
      if (!route.request().headers()["next-action"] || unanswered > 0) {
        return route.continue()
      }
      unanswered++
    },
  )
  await eventually(page, async () => expect(unanswered).toBe(1))
  await storePass(id)

  await eventually(page, () =>
    expect(latest(page)).toContainText("Passed", { timeout: 200 }),
  )
  await expect(answerBox(page)).toHaveValue("echo typed")
  expect(seen).toMatchObject({ pageLoads: 1, pageErrors: [] })
})

test("a page waits for a rolling update to end before it reloads", async ({
  page,
}) => {
  const { id, seen } = await openRunningSubmission(page)
  // Longer than the page's own wait, which must start again each time the old
  // website answers. Odd, so the last check of the overlap is a rejected one.
  const update = await updateWebsite(page, { overlap: 23 })
  await eventually(page, async () => expect(update.overlapping).toBe(false))
  expect(seen.pageLoads).toBe(1)
  await storePass(id)

  await expectPassed(page)
  expect(seen.pageLoads).toBe(2)
  expect(update.rejected).toBeGreaterThanOrEqual(12 + 15)
  expect(seen.pageErrors).toEqual([])
})

test("a result that arrives during a rolling update is shown without loading the page again", async ({
  page,
}) => {
  const { id, seen } = await openRunningSubmission(page)
  const update = await updateWebsite(page, { overlap: 1_000 })
  await eventually(page, async () => expect(update.rejected).toBeGreaterThan(1))
  await storePass(id)

  await expectPassed(page)
  await letTimePass(page, 5)
  expect(seen).toMatchObject({ pageLoads: 1, pageErrors: [] })
})

test("a page doesn't reload after the learner leaves the result", async ({
  page,
}) => {
  const { id, seen } = await openRunningSubmission(page)
  const update = await updateWebsite(page)
  await storePass(id)
  await eventually(page, async () => expect(update.rejected).toBeGreaterThan(3))
  expect(seen.pageLoads).toBe(1)

  // The list of attempts would keep checking if it still said "Running".
  await page.getByRole("link", { name: "Exams" }).first().click()
  await expect(page).toHaveURL(`${websiteUrl}/exams`)
  await expect(verdict(page)).toBeHidden()
  const { checks } = seen
  await letTimePass(page, 25)
  expect(seen).toMatchObject({ pageLoads: 1, checks, pageErrors: [] })
})

test("a page that is still out of date after reloading asks the learner to reload", async ({
  page,
}) => {
  const { seen } = await openRunningSubmission(page)
  await updateWebsite(page, { newPageIsOld: true })

  await expectNotice(page, "easyshell was just updated")
  expect(seen.pageLoads).toBe(2)

  // It has stopped asking, and doesn't reload again.
  const { checks } = seen
  await letTimePass(page, 25)
  expect(seen).toMatchObject({ pageLoads: 2, checks, pageErrors: [] })
})

test("a page never reloads by itself when the browser doesn't save that it did", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {}
  })
  const { seen } = await openRunningSubmission(page)
  await updateWebsite(page, { newPageIsOld: true })

  await expectNotice(page, "easyshell was just updated")
  expect(seen).toMatchObject({ pageLoads: 1, pageErrors: [] })
})

test("a bug report started while the website is updated isn't lost", async ({
  page,
}) => {
  const { id, seen } = await openRunningSubmission(page)
  const update = await updateWebsite(page)
  await storePass(id)
  await eventually(page, async () => expect(update.rejected).toBeGreaterThan(3))
  const draft = page.getByRole("dialog").getByRole("textbox").first()
  await page.getByTestId("navbar-report-bug-btn").click()
  await draft.fill("My draft")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeHidden()

  await expectNotice(page, "easyshell was just updated")
  await expect(notice(page)).toContainText("Copy anything you've typed")
  expect(seen.pageLoads).toBe(1)
  await page.getByTestId("navbar-report-bug-btn").click()
  await expect(draft).toHaveValue("My draft")
  await page.keyboard.press("Escape")

  await notice(page).getByRole("button", { name: "Reload page" }).click()
  await expectPassed(page)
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
  await expect(notice(page)).toContainText("Guest results can't be recovered")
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

test("a testcase that couldn't be graded can be retried and isn't shown as wrong", async ({
  page,
}) => {
  const { id } = await openRunningSubmission(page)
  await sql`
    insert into easyshell_submission_testcase
      (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
    values (${id}, 1, '', 'coordinator: max attempts exceeded (3): The result couldn''t be delivered.',
      -1, now(), now(), false)`
  await sql`
    update easyshell_submission_testcase_queue set status = 'failed', attempts = 3
    where submission_id = ${id}`

  await eventually(page, () =>
    expect(page.getByTestId("not-graded-notice")).toBeVisible({ timeout: 100 }),
  )
  const reassurance = "This doesn't mean your answer is wrong."
  await expect(page.getByTestId("not-graded-notice")).toContainText(reassurance)

  await page.getByText("Testcase #1").click()
  await expect(page.getByRole("heading", { name: "Testcase #1" })).toBeVisible()
  await expect(page.getByText("Not graded", { exact: true })).toBeVisible()
  await expect(page.getByTestId("not-graded-notice")).toContainText(reassurance)
  await expect(page.getByText("Expected")).toBeHidden()
  await expect(page.getByText("max attempts exceeded")).toBeHidden()

  await page.getByRole("link", { name: "Back" }).click()
  await page.getByTestId("retry-testcase-btn-1").click()
  await expect(verdict(page)).toContainText("Running")
  await expect(page.getByTestId("not-graded-notice")).toBeHidden()
})

test("an answer being typed is kept while two websites answer in turn", async ({
  page,
}) => {
  let requests = 0
  let updating = false
  const websites = await serveBothWebsites(
    () => updating && requests++ % 2 === 0,
  )
  try {
    const id = await createRunningSubmission()
    const seen = watch(page)
    await page.goto(`${websites.url}${PROBLEM_PATH}?tab=submissions`)
    await answerBox(page).fill("echo next")
    await expect(latest(page)).toContainText("Running")

    updating = true
    await eventually(page, async () =>
      expect(websites.sent.toUpdated).toBeGreaterThan(2),
    )
    await storePass(id)
    await eventually(page, () =>
      expect(latest(page)).toContainText("Passed", { timeout: 200 }),
    )
    await expect(answerBox(page)).toHaveValue("echo next")
    await expect(answerBox(page)).toBeFocused()
    expect(seen).toMatchObject({ pageLoads: 1, pageErrors: [] })
  } finally {
    websites.close()
  }
})

test("a learner who is typing when the website is updated chooses when to reload, and keeps the answer", async ({
  page,
}) => {
  let updated = false
  const websites = await serveBothWebsites(() => updated)
  try {
    const id = await createRunningSubmission()
    const seen = watch(page)
    await page.goto(`${websites.url}${PROBLEM_PATH}?tab=submissions`)
    await answerBox(page).fill("echo next")
    await expect(latest(page)).toContainText("Running")

    updated = true
    await storePass(id)
    await eventually(page, () =>
      expect(notice(page)).toContainText("easyshell was just updated", {
        timeout: 200,
      }),
    )
    expect(seen).toMatchObject({ pageLoads: 1, pageErrors: [] })

    await expect(notice(page)).toContainText("An answer you've typed is saved.")
    await notice(page).getByRole("button", { name: "Reload page" }).click()
    await expect(latest(page)).toContainText("Passed")
    await expect(answerBox(page)).toHaveValue("echo next")
    await expect(notice(page)).toBeHidden()
  } finally {
    websites.close()
  }
})

test("a learner whose login ended is told to copy an answer that a reload would lose", async ({
  page,
  context,
}) => {
  await createRunningSubmission()
  await page.goto(`${websiteUrl}${PROBLEM_PATH}?tab=submissions`)
  await answerBox(page).fill("echo next")
  await updateWebsite(page)
  await context.clearCookies()
  await eventually(page, () =>
    expect(notice(page)).toContainText("Copy anything you've typed", {
      timeout: 200,
    }),
  )
  await expect(answerBox(page)).toHaveValue("echo next")
})

for (const answer of ["no answer", "a malformed answer"] as const) {
  test(`a learner is still told to reload when the login check gets ${answer}`, async ({
    page,
  }) => {
    await createRunningSubmission()
    await page.goto(`${websiteUrl}${PROBLEM_PATH}?tab=submissions`)
    await expect(latest(page)).toContainText("Running")
    await answerBox(page).fill("echo next")
    await updateWebsite(page)
    let loginChecks = 0
    await page.route("**/api/auth/get-session*", async (route) => {
      loginChecks++
      if (answer !== "no answer") await route.fulfill({ json: { session: {} } })
    })
    await eventually(page, () =>
      expect(notice(page)).toContainText("Copy anything you've typed", {
        timeout: 200,
      }),
    )
    expect(loginChecks).toBe(1)
    await expect(answerBox(page)).toHaveValue("echo next")
  })
}

test("a result stays on the page when the website is updated just after it arrives", async ({
  page,
}) => {
  // The old website answers the page's checks, and the updated one everything
  // else, so the result arrives before the page can tell there was an update.
  let checkId: string | undefined
  let updating = false
  const websites = await serveBothWebsites((request) => {
    const action = request.headers["next-action"] as string | undefined
    checkId ??= action
    return updating && action !== checkId
  })
  try {
    const { id, seen } = await openRunningSubmission(page, websites.url)
    updating = true
    await storePass(id)

    await expectPassed(page)
    await eventually(page, async () =>
      expect(websites.sent.toUpdated).toBeGreaterThan(0),
    )
    await letTimePass(page, 20)
    await expect(verdict(page)).toContainText("Passed")
    expect(seen).toMatchObject({ pageLoads: 1, pageErrors: [] })
  } finally {
    websites.close()
  }
})

test("a page opened during an update gets its scripts from the right website", async ({
  page,
}) => {
  // Every script and style is first asked for twice from the wrong website.
  const websites = await serveBothWebsites(({ url }) => {
    const { pathname, searchParams } = new URL(url!, websiteUrl)
    return (
      pathname.startsWith("/_next/static/") &&
      Number(searchParams.get("retry")) < 2
    )
  })
  try {
    const seen = watch(page)
    const missing: string[] = []
    page.on("response", (response) => {
      if (response.status() === 404) missing.push(response.url())
    })
    await page.goto(`${websites.url}${PROBLEM_PATH}?tab=submissions`)
    await expect(answerBox(page)).toBeVisible()
    expect(missing).toEqual([])
    expect(seen).toMatchObject({ pageLoads: 1, pageErrors: [] })
  } finally {
    websites.close()
  }
})
