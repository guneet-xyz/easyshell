import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test as base, expect, type Page } from "@playwright/test"
import postgres from "postgres"

const BROWSER_STATE_PATH = path.join(
  os.tmpdir(),
  "easyshell-e2e-browser-state.json",
)

type BrowserState = {
  websiteUrl: string
  coordinatorUrl: string
  databaseUrl: string
}

function readBrowserState(): BrowserState {
  const raw = fs.readFileSync(BROWSER_STATE_PATH, "utf8")
  return JSON.parse(raw) as BrowserState
}

const test = base.extend<{
  websiteUrl: string
  errors: { pageErrors: string[]; consoleErrors: string[] }
}>({
  websiteUrl: async ({}, use) => {
    await use(readBrowserState().websiteUrl)
  },
  errors: async ({ page }, use) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    const onPageError = (err: Error) => {
      pageErrors.push(err.stack ?? err.message)
    }
    const onConsole = (msg: { type: () => string; text: () => string }) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text())
      }
    }
    page.on("pageerror", onPageError)
    page.on("console", onConsole)
    await use({ pageErrors, consoleErrors })
    page.off("pageerror", onPageError)
    page.off("console", onConsole)
  },
})

async function gotoExpect200(page: Page, url: string): Promise<void> {
  const res = await page.goto(url, { waitUntil: "load" })
  expect(res, `Expected HTTP response for ${url}`).not.toBeNull()
  expect(res?.status(), `Expected HTTP 200 for ${url}`).toBe(200)
}

test.describe("easyshell browser E2E — learner journeys", () => {
  test("landing, browse search/filter, LFCS/CKAD tracks, and exams render cleanly with zero errors", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    // 1. Landing page (/)
    await gotoExpect200(page, `${websiteUrl}/`)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

    // 2. Browse (/browse) + client search filter interactivity
    await gotoExpect200(page, `${websiteUrl}/browse`)
    const problemsRegion = page.getByRole("region", { name: "Problems" })
    const searchInput = problemsRegion.getByRole("searchbox", {
      name: "Search problems",
    })
    const clearSearchButton = problemsRegion.getByRole("button", {
      name: "Clear search",
    })
    await expect(searchInput).toBeVisible()
    await expect(async () => {
      await searchInput.fill("say-hello")
      await expect(clearSearchButton).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 10_000 })
    await expect(
      problemsRegion.getByRole("link", { name: /Say Hello to the Shell/i }),
    ).toBeVisible()
    await expect(
      problemsRegion.getByRole("link", { name: /Find That File/i }),
    ).toBeHidden()

    // Clear search and verify filter resets cleanly.
    await clearSearchButton.click()
    await expect(searchInput).toHaveValue("")
    await expect(
      problemsRegion.getByRole("link", { name: /Find That File/i }),
    ).toBeVisible()

    // 3. LFCS Track (/tracks/lfcs)
    await gotoExpect200(page, `${websiteUrl}/tracks/lfcs`)
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      /LFCS|Linux/i,
    )

    // 4. CKAD Track (/tracks/ckad)
    await gotoExpect200(page, `${websiteUrl}/tracks/ckad`)
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      /CKAD|Kubernetes/i,
    )

    // 5. Mock Exams (/exams)
    await gotoExpect200(page, `${websiteUrl}/exams`)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
    expect(errors.consoleErrors, "Expected zero console errors").toEqual([])
  })

  test("browse explains empty results and resets every filter on a slow page", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    const problems = page.getByRole("region", { name: "Problems" })
    await gotoExpect200(
      page,
      `${websiteUrl}/browse?q=no-such-problem&sort=id-desc`,
    )
    await expect(
      problems.getByText(/searching by problem number, title word or tag\./),
    ).toBeVisible()

    await page.route("**/browse*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600))
      await route.continue()
    })
    await problems
      .getByRole("button", { name: "Reset filters", exact: true })
      .first()
      .click()
    await expect(
      problems.getByRole("searchbox", { name: "Search problems" }),
    ).toHaveValue("")
    await page.waitForTimeout(2_500)
    await expect(page).toHaveURL(/\/browse$/)
    await expect(
      problems.getByRole("combobox", { name: "Sort problems" }),
    ).toHaveValue("id-asc")

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
  })

  test("browse status and bookmark icons show a tooltip and open the problem", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    const signIn = await page.request.post(
      `${websiteUrl}/api/auth/sign-in/anonymous`,
      { headers: { origin: websiteUrl }, data: {} },
    )
    expect(signIn.status()).toBe(200)
    const { user } = (await signIn.json()) as { user: { id: string } }

    // Problem 1 is solved and bookmarked, problem 3 is attempted.
    const sql = postgres(readBrowserState().databaseUrl, { max: 1 })
    try {
      await sql`insert into easyshell_bookmark (user_id, problem_id) values (${user.id}, 1)`
      for (const { problemId, passed } of [
        { problemId: 1, passed: true },
        { problemId: 3, passed: false },
      ]) {
        const [submission] = await sql<Array<{ id: number }>>`
          insert into easyshell_submissions (user_id, problem_id, input)
          values (${user.id}, ${problemId}, 'true') returning id`
        await sql`
          insert into easyshell_submission_testcase
            (submission_id, testcase_id, stdout, stderr, exit_code, started_at, finished_at, success)
          values (${submission!.id}, 1, '', '', 0, now(), now(), ${passed})`
      }
    } finally {
      await sql.end()
    }

    const problems = page.getByRole("region", { name: "Problems" })
    for (const label of ["Unsolved", "Attempted", "Solved", "Bookmarked"]) {
      await test.step(label, async () => {
        await gotoExpect200(page, `${websiteUrl}/browse`)
        const row = problems
          .getByRole("link")
          .filter({ has: page.getByLabel(label, { exact: true }) })
          .first()
        const href = await row.getAttribute("href")
        const icon = row.getByLabel(label, { exact: true })

        // The tooltip only appears once the page is interactive.
        await expect(async () => {
          await page.mouse.move(0, 0)
          await icon.hover()
          await expect(page.getByRole("tooltip", { name: label })).toBeAttached(
            { timeout: 1_000 },
          )
        }).toPass({ timeout: 10_000 })

        await icon.click()
        await expect(page).toHaveURL(`${websiteUrl}${href}`)
      })
    }

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
  })

  test("wiki index search and editorial spoiler gate unblur/inert workflow", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    // 1. Wiki index (/wiki) — study guides & walkthrough search filter
    await gotoExpect200(page, `${websiteUrl}/wiki`)
    await expect(
      page.getByRole("heading", { level: 1, name: /Wiki & Study Guides/i }),
    ).toBeVisible()
    await expect(
      page.getByRole("heading", { level: 2, name: /Featured Study Guides/i }),
    ).toBeVisible()

    const walkthroughSearch = page.getByRole("textbox", {
      name: "Search guides and walkthroughs",
    })
    const clearWalkthroughSearch = page.getByRole("button", {
      name: "Clear wiki search",
    })
    await expect(walkthroughSearch).toBeVisible()
    await expect(async () => {
      await walkthroughSearch.fill("sre-nginx-502-bad-upstream")
      await expect(clearWalkthroughSearch).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 10_000 })
    const walkthroughLink = page
      .locator('a[href="/wiki/sre-nginx-502-bad-upstream"]')
      .first()
    await expect(walkthroughLink).toBeVisible()

    // 2. Standalone editorial SSR page with spoiler gate (/wiki/sre-nginx-502-bad-upstream)
    await gotoExpect200(page, `${websiteUrl}/wiki/sre-nginx-502-bad-upstream`)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

    const confirmCard = page.getByTestId("wiki-editorial-confirm-card")
    const editorialContent = page.getByTestId("wiki-editorial-content")
    await expect(confirmCard).toBeVisible()
    await expect(editorialContent).toHaveAttribute("data-locked", "true")
    await expect
      .poll(() =>
        editorialContent.evaluate((el) => (el as HTMLElement).inert === true),
      )
      .toBe(true)

    // Click "Show Editorial" -> preview unblurs, inert clears, solution & Copy button appear.
    await page.getByTestId("wiki-show-editorial-btn").click()
    await expect(confirmCard).toBeHidden()
    await expect(page.getByTestId("wiki-editorial-unlocked-bar")).toBeVisible()
    await expect(editorialContent).toHaveAttribute("data-locked", "false")
    await expect
      .poll(() =>
        editorialContent.evaluate((el) => (el as HTMLElement).inert === false),
      )
      .toBe(true)
    await expect(editorialContent).toContainText("nginx -s reload")
    await expect(
      editorialContent
        .getByRole("button", { name: "Copy code to clipboard" })
        .first(),
    ).toBeVisible()

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
    expect(errors.consoleErrors, "Expected zero console errors").toEqual([])
  })

  test("wiki search looks through page text without showing it", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    const search = page.getByRole("textbox", {
      name: "Search guides and walkthroughs",
    })
    const results = page.locator("#walkthroughs li")
    const phrase = "crontab -u backupops"
    const responses: string[] = []
    page.on("response", (response) => {
      if (response.request().headers()["next-action"]) {
        void response.text().then((text) => responses.push(text))
      }
    })

    // The page doesn't carry the text or ask for it before a search.
    const html = await (await page.request.get(`${websiteUrl}/wiki`)).text()
    expect(html).toContain("lfcs-cron-backup-schedule")
    expect(html).not.toContain(phrase)
    await gotoExpect200(page, `${websiteUrl}/wiki`)
    await expect(results.first()).toBeVisible()
    expect(responses).toEqual([])

    await search.pressSequentially(phrase, { delay: 20 })
    await expect(results).toHaveCount(1)
    await expect(
      results.locator('a[href="/wiki/lfcs-cron-backup-schedule"]').first(),
    ).toBeVisible()
    await expect(results.getByText("Spoilers")).toBeVisible()
    await expect(results).not.toContainText(phrase)
    await expect.poll(() => responses.length).toBeGreaterThan(0)
    expect(responses.join("\n")).not.toContain("crontab")

    // Study guides are found too.
    await search.fill("kubectl rollout")
    await expect(
      results.filter({ hasText: "Study Guide" }).first(),
    ).toBeVisible()

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
    expect(errors.consoleErrors, "Expected zero console errors").toEqual([])
  })

  test("wiki search announces the result count once a search settles", async ({
    page,
    websiteUrl,
  }) => {
    const search = page.getByRole("textbox", {
      name: "Search guides and walkthroughs",
    })
    const status = page.locator("#walkthroughs").getByRole("status")
    await gotoExpect200(page, `${websiteUrl}/wiki`)
    await expect(status).toBeEmpty()

    await search.fill("cront")
    await expect(status).toHaveText(/^\d+ pages found for “cront”$/)
    await search.fill("crontab")
    await expect(status).toHaveText(/^\d+ pages found for “crontab”$/)

    // Both searches are already loaded, so typing back and forth between them
    // settles at once each time. Only the last one may be announced.
    await status.evaluate((element) => {
      const announced: string[] = []
      Object.assign(window, { announced })
      new MutationObserver(() =>
        announced.push(element.textContent ?? ""),
      ).observe(element, {
        childList: true,
        characterData: true,
        subtree: true,
      })
    })
    await search.press("End")
    for (const key of ["Backspace", "Backspace", "a", "b"]) {
      await search.press(key)
    }
    await search.press("Backspace")
    await search.press("Backspace")
    await expect(status).toHaveText(/^\d+ pages found for “cront”$/)
    expect(
      await page.evaluate(
        () => (window as unknown as { announced: string[] }).announced,
      ),
    ).toHaveLength(1)

    await search.fill("zzqqxx")
    await expect(status).toHaveText(
      "No matching guides or walkthroughs for “zzqqxx”",
    )
    await search.fill("")
    await expect(status).toBeEmpty()
  })

  test("wiki search falls back to titles, summaries and tags when text search fails", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    const search = page.getByRole("textbox", {
      name: "Search guides and walkthroughs",
    })
    const results = page.locator("#walkthroughs li")
    let failing = true
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route("**/wiki", async (route) => {
      if (!route.request().headers()["next-action"] || !failing) {
        return route.continue()
      }
      await held
      await route.abort()
    })

    await gotoExpect200(page, `${websiteUrl}/wiki`)
    await search.fill("Say Hello")
    const titleMatch = results.locator('a[href="/wiki/say-hello"]').first()
    await expect(titleMatch).toBeVisible()
    await expect(page.getByText("Searching page text…").first()).toBeAttached()
    release()
    await expect(
      page.getByRole("alert").filter({ hasText: "Couldn't search" }),
    ).toBeVisible()
    await expect(titleMatch).toBeVisible()

    failing = false
    await page.getByRole("button", { name: "Try again" }).click()
    await expect(
      page.getByRole("alert").filter({ hasText: "Couldn't search" }),
    ).toBeHidden()
    await expect(search).toBeFocused()

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
  })

  test("problem workspace (say-hello): Description/Editorial tabs, inline spoiler shield, and Hints confirmation modal", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    await gotoExpect200(page, `${websiteUrl}/problems/say-hello`)

    const descTab = page.getByTestId("left-tab-description")
    const editorialTab = page.getByTestId("left-tab-editorial")
    await expect(descTab).toBeVisible()
    await expect(editorialTab).toBeVisible()

    // 1. Switch to Editorial tab -> inline spoiler shield -> Reveal Editorial loads solution.
    await editorialTab.click()
    const spoilerShield = page.getByTestId("editorial-spoiler-shield")
    await expect(spoilerShield).toBeVisible()
    await spoilerShield
      .getByRole("button", { name: "Reveal Editorial" })
      .click()

    await expect(spoilerShield).toBeHidden()
    await expect(page.getByTestId("editorial-unlocked-pill")).toBeVisible()
    await expect(page.getByText('echo "Hello, World!"')).toBeVisible()

    // 2. Switch back to Description tab -> interact with Hints accordion confirmation modal.
    await descTab.click()
    const hint1Trigger = page.getByRole("button", { name: /^Hint #1\b/i })
    const hint2Trigger = page.getByRole("button", { name: /^Hint #2\b/i })
    await expect(hint1Trigger).toBeVisible()
    await expect(hint2Trigger).toBeDisabled()

    // Open modal -> Cancel closes dialog and restores focus to Hint #1 trigger.
    await hint1Trigger.click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(
      dialog.getByRole("heading", { name: "Reveal Hint #1?" }),
    ).toBeVisible()

    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(dialog).toBeHidden()
    await expect(hint1Trigger).toBeFocused()
    await expect(hint1Trigger).toContainText("Locked")

    // Re-open modal -> Confirm reveals Hint #1 and sequentially unlocks Hint #2.
    await hint1Trigger.click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "Reveal Hint #1" }).click()
    await expect(dialog).toBeHidden()
    await expect(hint1Trigger).toContainText("Viewed")
    await expect(hint2Trigger).toBeEnabled()
    await expect(page.getByText(/echo/i).first()).toBeVisible()

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
    expect(errors.consoleErrors, "Expected zero console errors").toEqual([])
  })

  test("problem workspace (say-hello): Prompt settings dialog opens, closes, and saves the multi-line prompt", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    await gotoExpect200(
      page,
      `${websiteUrl}/problems/say-hello?tab=submissions`,
    )

    const trigger = page.getByRole("button", { name: "Prompt settings" })
    const prompt = page.getByRole("textbox", {
      name: "Shell command submission",
    })
    const dialog = page.getByRole("dialog", { name: "Prompt Settings" })
    const multilineSwitch = dialog.getByRole("switch", {
      name: "Multi-Line Submission Prompt",
    })

    // 1. Single-line by default: Enter does not add a line.
    await prompt.fill("echo one")
    await prompt.press("Enter")
    await expect(prompt).toHaveValue("echo one")

    // 2. Mouse: open -> Close button returns focus to the trigger.
    await trigger.click()
    await expect(dialog).toBeVisible()
    await expect(multilineSwitch).not.toBeChecked()
    await dialog.getByRole("button", { name: "Close" }).click()
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()

    // 3. Keyboard: open -> turn on multi-line -> Escape returns focus.
    await trigger.press("Enter")
    await expect(dialog).toBeVisible()
    await multilineSwitch.press("Space")
    await expect(multilineSwitch).toBeChecked()
    // While the trigger's tooltip fades out, Escape goes to it instead.
    await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()

    // 4. The setting applies straight away and keeps the typed command.
    await prompt.press("End")
    await prompt.press("Enter")
    await prompt.pressSequentially("echo two")
    await expect(prompt).toHaveValue("echo one\necho two")

    // 5. The setting survives a reload.
    await page.reload()
    await prompt.fill("echo one")
    await prompt.press("Enter")
    await expect(prompt).toHaveValue("echo one\n")
    await trigger.press("Space")
    await expect(multilineSwitch).toBeChecked()

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
    expect(errors.consoleErrors, "Expected zero console errors").toEqual([])
  })

  test("admin auth gate redirects unauthenticated visitors from /admin/runners to /login?callback=%2Fadmin%2Frunners", async ({
    page,
    websiteUrl,
    errors,
  }) => {
    await page.goto(`${websiteUrl}/admin/runners`, {
      waitUntil: "domcontentloaded",
    })
    await page.waitForURL((url) => url.pathname === "/login")

    const finalUrl = new URL(page.url())
    expect(finalUrl.pathname).toBe("/login")
    expect(finalUrl.searchParams.get("callback")).toBe("/admin/runners")
    expect(page.url()).toContain("/login?callback=%2Fadmin%2Frunners")

    expect(errors.pageErrors, "Expected zero uncaught pageerrors").toEqual([])
    expect(errors.consoleErrors, "Expected zero console errors").toEqual([])
  })
})
