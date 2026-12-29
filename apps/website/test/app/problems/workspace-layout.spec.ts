import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUTs ───────────────────────

const { envState, searchParamsState, pathnameState } = vi.hoisted(() => ({
  envState: {
    DATABASE_URL: "postgres://test",
    COORDINATOR_URL: "http://test-coordinator:4100",
    WEBSITE_TOKEN: "test-token",
    BETTER_AUTH_SECRET: "test-secret-at-least-32-characters",
    BETTER_AUTH_URL: "http://localhost:3000",
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
  searchParamsState: {
    current: new URLSearchParams(),
  },
  pathnameState: {
    current: "/problems/grep-basics",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

vi.mock("@xterm/xterm/css/xterm.css", () => ({}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    prefetch: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => pathnameState.current,
  useSearchParams: () => searchParamsState.current,
}))

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => React.createElement("a", { href, ...rest }, children),
}))

vi.mock("next/dynamic", () => ({
  default: () => {
    return function MockDynamic({ children }: { children?: React.ReactNode }) {
      return React.createElement(React.Fragment, null, children)
    }
  },
}))

vi.mock("@/lib/client", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn() }),
}))

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      anonymous: vi.fn(),
    },
  },
}))

vi.mock("@/lib/server/actions/get-terminal-session", () => ({
  getTerminalSession: vi.fn(),
}))

vi.mock("@/lib/server/actions/get-terminal-pty-ticket", () => ({
  getTerminalPtyTicket: vi.fn(),
}))

vi.mock("@/lib/server/actions/kill-terminal-session", () => ({
  killTerminalSession: vi.fn(),
}))

vi.mock("@/lib/server/actions/kill-terminal-sessions", () => ({
  killTerminalSessions: vi.fn(),
}))

vi.mock("@/lib/server/actions/get-active-terminal-sessions", () => ({
  getActiveTerminalSessions: vi.fn(),
}))

vi.mock("@/lib/server/actions/is-session-alive", () => ({
  isSessionAlive: vi.fn(),
}))

vi.mock("@/lib/server/actions/submit-terminal-session-command", () => ({
  submitTerminalSessionCommand: vi.fn(),
}))

vi.mock("@/lib/server/actions/evaluate-live-session", () => ({
  evaluateLiveSession: vi.fn(),
}))

vi.mock("@/lib/server/actions/exams", () => ({
  finishExamAttempt: vi.fn(),
  recordExamQuestionSubmission: vi.fn(),
  toggleExamQuestionFlag: vi.fn(),
}))

vi.mock("@/lib/server/actions/new-submission", () => ({
  newSubmission: vi.fn(),
}))

vi.mock("@/lib/server/actions/get-submission-info", () => ({
  getSubmissionInfo: vi.fn(),
}))

vi.mock("@/lib/server/actions/get-user-submissions", () => ({
  getMoreUserSubmissions: vi.fn(),
}))

vi.mock("@/components/markdown/dynamic", () => ({
  MarkdownClient: () =>
    React.createElement("div", { "data-testid": "mock-markdown" }, "Problem"),
}))

vi.mock("@/components/report-bug-button", () => ({
  ReportBugButton: () =>
    React.createElement("button", { type: "button" }, "Report"),
}))

// ── Import SUTs AFTER mocks are registered ───────────────────────────────────

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { ProblemPageTabs } =
  await import("@/app/problems/[problemSlug]/_components/tabs")
const { LaptopView } =
  await import("@/app/problems/[problemSlug]/_components/laptop-view")
const { MobileView } =
  await import("@/app/problems/[problemSlug]/_components/mobile-view")
const { TestcaseTabs } =
  await import("@/app/problems/[problemSlug]/_components/testcases/tabs")
const { TestcaseTerminal, getTerminalLaunchCopy, getTerminalTabLabel } =
  await import("@/app/problems/[problemSlug]/_components/testcases/terminal")
const { PtyTerminal } =
  await import("@/app/problems/[problemSlug]/_components/testcases/pty-terminal")
const { Submissions } =
  await import("@/app/problems/[problemSlug]/_components/submissions")
const { LiveVerifyResults } =
  await import("@/app/problems/[problemSlug]/_components/submissions/live-verify-results")
const { ExamWorkspace } =
  await import("@/app/exams/[attemptId]/_components/exam-workspace")

function renderWithTooltip(element: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(TooltipProvider, null, element),
  )
}

function getTagWithAttribute(html: string, attrFragment: string): string {
  const regex = new RegExp(`<[^>]*${attrFragment}[^>]*>`, "i")
  const match = html.match(regex)
  return match?.[0] ?? ""
}

function getActiveTabPanelTag(html: string): string {
  const tags = html.match(/<div\b[^>]*>/gi) ?? []
  return (
    tags.find(
      (tag) =>
        tag.includes('role="tabpanel"') && tag.includes('data-state="active"'),
    ) ?? ""
  )
}

const emptySubmissions = {
  submissions: [],
  totalCount: 0,
  hasMore: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  searchParamsState.current = new URLSearchParams()
  pathnameState.current = "/problems/grep-basics"
})

describe("ProblemPageTabs overflow and flex chain", () => {
  it("locks non-scrollable tabs (Testcases) with overflow-hidden and preserves overflow-y-auto on scrollable tabs (Submissions)", () => {
    searchParamsState.current = new URLSearchParams("tab=testcases")
    const testcasesHtml = renderToStaticMarkup(
      React.createElement(ProblemPageTabs, {
        defaultValue: "testcases",
        tabs: [
          {
            title: "Testcases",
            value: "testcases",
            scrollable: false,
            content: React.createElement("div", null, "Terminal pane"),
          },
          {
            title: "Submissions",
            value: "submissions",
            scrollable: true,
            content: React.createElement("div", null, "Submissions list"),
          },
        ],
      }),
    )

    const activeTestcasesPanel = getActiveTabPanelTag(testcasesHtml)
    expect(activeTestcasesPanel).toContain("min-h-0")
    expect(activeTestcasesPanel).toContain("flex-1")
    expect(activeTestcasesPanel).toContain("overflow-hidden")
    expect(activeTestcasesPanel).not.toContain("overflow-y-auto")

    searchParamsState.current = new URLSearchParams("tab=submissions")
    const submissionsHtml = renderToStaticMarkup(
      React.createElement(ProblemPageTabs, {
        defaultValue: "testcases",
        tabs: [
          {
            title: "Testcases",
            value: "testcases",
            scrollable: false,
            content: React.createElement("div", null, "Terminal pane"),
          },
          {
            title: "Submissions",
            value: "submissions",
            scrollable: true,
            content: React.createElement("div", null, "Submissions list"),
          },
        ],
      }),
    )

    const activeSubmissionsPanel = getActiveTabPanelTag(submissionsHtml)
    expect(activeSubmissionsPanel).toContain("min-h-0")
    expect(activeSubmissionsPanel).toContain("flex-1")
    expect(activeSubmissionsPanel).toContain("overflow-y-auto")
    expect(activeSubmissionsPanel).not.toContain("overflow-hidden")
  })

  it("edge path: falls back to defaultValue when an unknown tab query param is requested", () => {
    searchParamsState.current = new URLSearchParams("tab=nonexistent")
    const html = renderToStaticMarkup(
      React.createElement(ProblemPageTabs, {
        defaultValue: "testcases",
        tabs: [
          {
            title: "Testcases",
            value: "testcases",
            scrollable: false,
            content: React.createElement("div", null, "Terminal pane"),
          },
          {
            title: "Submissions",
            value: "submissions",
            scrollable: true,
            content: React.createElement("div", null, "Submissions list"),
          },
        ],
      }),
    )

    expect(html).toContain("Terminal pane")
    const activePanel = getActiveTabPanelTag(html)
    expect(activePanel).toContain("overflow-hidden")
    expect(activePanel).not.toContain("overflow-y-auto")
  })
})

describe("LaptopView & MobileView viewport-locked terminal layout", () => {
  const sampleProblemContent = React.createElement(
    "div",
    { className: "flex h-full min-h-0 flex-col" },
    React.createElement(
      "div",
      {
        "data-testid": "problem-body-scroll",
        className: "min-h-0 flex-1 overflow-y-auto",
      },
      "Long problem statement",
    ),
  )

  it("wraps ResizablePanelGroup in a viewport-locked overflow-hidden container and keeps Testcases non-scrollable on desktop", () => {
    const html = renderWithTooltip(
      React.createElement(LaptopView, {
        problemId: 1,
        problemSlug: "grep-basics",
        problemContent: sampleProblemContent,
        testcaseIds: [1, 2],
        submissions: emptySubmissions,
        terminalMode: "pty",
        gradingMode: "script",
        isAuthenticated: true,
        isAnonymous: false,
        onAnonymousSessionStarted: vi.fn(),
      }),
    )

    // Outer viewport wrapper beats react-resizable-panels' inline style="height: 100%"
    expect(html).toContain(
      "flex h-[calc(100dvh-3.5rem-1px)] min-h-0 w-full flex-col overflow-hidden",
    )
    expect(html).not.toContain("h-[calc(100vh-57px)]")
    expect(html).not.toContain("min-h-80")

    // Both ResizablePanels enforce flex h-full min-h-0 flex-col overflow-hidden
    const panelTags = html.match(/<div\b[^>]*data-panel-id="[^>]*>/gi) ?? []
    expect(panelTags).toHaveLength(2)
    for (const panelTag of panelTags) {
      expect(panelTag).toContain("flex")
      expect(panelTag).toContain("h-full")
      expect(panelTag).toContain("min-h-0")
      expect(panelTag).toContain("flex-col")
      expect(panelTag).toContain("overflow-hidden")
    }

    // Left problem body stays scrollable
    const problemBodyTag = getTagWithAttribute(
      html,
      'data-testid="problem-body-scroll"',
    )
    expect(problemBodyTag).toContain("overflow-y-auto")

    // Active Testcases tab panel is strictly overflow-hidden
    const activeTestcasesPanel = getActiveTabPanelTag(html)
    expect(activeTestcasesPanel).toContain("min-h-0")
    expect(activeTestcasesPanel).toContain("flex-1")
    expect(activeTestcasesPanel).toContain("overflow-hidden")
    expect(activeTestcasesPanel).not.toContain("overflow-y-auto")
  })

  it("keeps the Submissions tab scrollable on desktop", () => {
    searchParamsState.current = new URLSearchParams("tab=submissions")
    const html = renderWithTooltip(
      React.createElement(LaptopView, {
        problemId: 1,
        problemSlug: "grep-basics",
        problemContent: sampleProblemContent,
        testcaseIds: [1],
        submissions: emptySubmissions,
        terminalMode: "pty",
        gradingMode: "script",
        isAuthenticated: true,
        isAnonymous: false,
        onAnonymousSessionStarted: vi.fn(),
      }),
    )

    const activeSubmissionsPanel = getActiveTabPanelTag(html)
    expect(activeSubmissionsPanel).toContain("min-h-0")
    expect(activeSubmissionsPanel).toContain("flex-1")
    expect(activeSubmissionsPanel).toContain("overflow-y-auto")

    const submissionsHtml = renderWithTooltip(
      React.createElement(Submissions, {
        problemId: 1,
        problemSlug: "grep-basics",
        pastSubmissions: emptySubmissions,
        gradingMode: "live_verify",
        isAuthenticated: true,
      }),
    )
    // Inner Submissions container uses shrink-0 so bottom pb-4 is preserved when scrolling
    expect(submissionsHtml).toContain(
      "flex min-h-full shrink-0 flex-col gap-4 px-1 pt-1 pb-4",
    )
    // Deliberate copy update: live_verify Submissions banner & empty state reference
    // "Submit & Evaluate" instead of "Evaluate Environment".
    expect(submissionsHtml).toContain("Submit &amp; Evaluate")
    expect(submissionsHtml).not.toContain("Evaluate Environment")
  })

  it("locks MobileView to dynamic viewport height without outer scrolling on the Testcases tab", () => {
    searchParamsState.current = new URLSearchParams("tab=testcases")
    const html = renderWithTooltip(
      React.createElement(MobileView, {
        problemId: 1,
        problemSlug: "grep-basics",
        problemContent: sampleProblemContent,
        testcaseIds: [1, 2],
        submissions: emptySubmissions,
        terminalMode: "pty",
        gradingMode: "script",
        isAuthenticated: true,
        isAnonymous: false,
        onAnonymousSessionStarted: vi.fn(),
      }),
    )

    expect(html).toContain(
      "flex h-[calc(100dvh-3.5rem-1px)] min-h-0 flex-col overflow-hidden p-2",
    )
    expect(html).not.toContain("min-h-80")

    const activePanel = getActiveTabPanelTag(html)
    expect(activePanel).toContain("overflow-hidden")
    expect(activePanel).not.toContain("overflow-y-auto")
  })
})

describe("TestcaseTabs, TestcaseTerminal & PtyTerminal flex chain", () => {
  it("renders PtyTerminal with flex-1 min-h-0 overflow-hidden and a shrink-0 Session # footer without min-h-80", () => {
    const html = renderWithTooltip(
      React.createElement(PtyTerminal, {
        problemId: 1,
        problemSlug: "grep-basics",
        testcase: 1,
        session: {
          id: 42,
          createdAt: new Date("2026-12-14T10:00:00Z"),
          expiresAt: new Date("2026-12-14T11:00:00Z"),
        },
        gradingMode: "live_verify",
        restarting: false,
        closing: false,
        handleCloseTerminal: vi.fn(),
      }),
    )

    expect(html).toContain(
      "flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden",
    )
    expect(html).toContain("Session #42")
    // Deliberate copy update: renamed "Evaluate Environment" -> "Submit & Evaluate"
    // so learners clearly know clicking it records a graded submission.
    expect(html).toContain("Submit &amp; Evaluate")
    expect(html).not.toContain("Evaluate Environment")
    expect(html).not.toContain("min-h-80")

    const canvasTag = getTagWithAttribute(
      html,
      'data-testid="pty-terminal-canvas"',
    )
    expect(canvasTag).toContain("min-h-0")
    expect(canvasTag).toContain("flex-1")
    expect(canvasTag).toContain("overflow-hidden")
  })

  it("renders subtle Ctrl+C cancel shortcut hint alongside Copy / Paste in PtyTerminal toolbar", () => {
    const html = renderWithTooltip(
      React.createElement(PtyTerminal, {
        problemId: 1,
        problemSlug: "grep-basics",
        testcase: 1,
        session: {
          id: 42,
          createdAt: new Date("2026-12-14T10:00:00Z"),
          expiresAt: new Date("2026-12-14T11:00:00Z"),
        },
        gradingMode: "script",
        restarting: false,
        closing: false,
        handleCloseTerminal: vi.fn(),
      }),
    )

    expect(html).toContain("Copy / Paste")
    expect(html).toContain("Ctrl+Shift+C / V")

    const cancelHintTag = getTagWithAttribute(
      html,
      'data-testid="pty-cancel-shortcut-hint"',
    )
    expect(cancelHintTag).toContain("hidden")
    expect(cancelHintTag).toContain("lg:inline-flex")
    expect(cancelHintTag).toContain(
      'title="Press Ctrl+C to cancel an open multi-line (&gt; ) prompt or stop a running command"',
    )

    expect(html).toMatch(
      /data-testid="pty-cancel-shortcut-hint"[^>]*><span>Cancel<\/span><kbd[^>]*>Ctrl\+C<\/kbd><\/span>/,
    )
  })

  it("renders TestcaseTabs with locked flex-1 min-h-0 overflow-hidden wrappers and falls back safely on invalid testcase param", () => {
    searchParamsState.current = new URLSearchParams("testcase=999")
    const html = renderWithTooltip(
      React.createElement(TestcaseTabs, {
        problemId: 1,
        problemSlug: "grep-basics",
        testcases: [1, 2],
        terminalMode: "pty",
        gradingMode: "script",
        isAuthenticated: false,
        isAnonymous: false,
      }),
    )

    expect(html).toContain(
      "flex h-full min-h-0 flex-1 flex-col overflow-hidden",
    )
    expect(html).toContain(
      "flex min-h-0 flex-1 flex-col overflow-hidden px-1 pt-1 pb-1",
    )
    expect(html).toContain("grep-basics-1")
    expect(html).not.toContain("min-h-80")
  })

  it("renders unauthenticated LaunchLiveTerminal and authenticated LoadingTestcaseTerminal without rigid min-h-80", () => {
    const guestHtml = renderWithTooltip(
      React.createElement(TestcaseTerminal, {
        problemId: 1,
        problemSlug: "grep-basics",
        testcase: 1,
        isAuthenticated: false,
        isAnonymous: false,
      }),
    )
    expect(guestHtml).toContain("Launch Live Terminal")
    expect(guestHtml).toContain(
      "h-full min-h-0 flex-1 flex-col overflow-hidden",
    )
    expect(guestHtml).not.toContain("min-h-80")

    const loadingHtml = renderWithTooltip(
      React.createElement(TestcaseTerminal, {
        problemId: 1,
        problemSlug: "grep-basics",
        testcase: 1,
        isAuthenticated: true,
        isAnonymous: false,
      }),
    )
    expect(loadingHtml).toContain("Starting sandbox...")
    expect(loadingHtml).toContain(
      "h-full min-h-0 flex-1 flex-col overflow-hidden",
    )
    expect(loadingHtml).not.toContain("min-h-80")
  })

  it("renders runtime-aware terminal launch copy and grading-aware Terminal tab labels", () => {
    expect(getTerminalLaunchCopy("k8s-cluster").description).toContain(
      "Launch an isolated k3s Kubernetes VM",
    )
    expect(getTerminalLaunchCopy("linux-systemd").description).toContain(
      "Launch an isolated Linux VM",
    )
    expect(getTerminalLaunchCopy("linux-container").description).toContain(
      "Launch an isolated Linux container",
    )
    expect(getTerminalLaunchCopy("alpine-shell").description).toContain(
      "Launch an isolated Linux container",
    )

    expect(getTerminalTabLabel("live_verify")).toBe("Terminal")
    expect(getTerminalTabLabel("script")).toBe("Terminal & Tests")

    const k8sHtml = renderWithTooltip(
      React.createElement(TestcaseTerminal, {
        problemId: 170,
        problemSlug: "ckad-pod-probe",
        testcase: 1,
        runtime: "k8s-cluster",
        gradingMode: "live_verify",
        isAuthenticated: false,
        isAnonymous: false,
      }),
    )
    expect(k8sHtml).toContain("Try it in a live Kubernetes sandbox")
    expect(k8sHtml).toContain("Launch an isolated k3s Kubernetes VM")

    const vmHtml = renderWithTooltip(
      React.createElement(TestcaseTerminal, {
        problemId: 150,
        problemSlug: "systemd-unit-fix",
        testcase: 1,
        runtime: "linux-systemd",
        gradingMode: "live_verify",
        isAuthenticated: false,
        isAnonymous: false,
      }),
    )
    expect(vmHtml).toContain("Try it in a live Linux VM")
    expect(vmHtml).toContain("Launch an isolated Linux VM")

    const mobileLiveVerifyHtml = renderWithTooltip(
      React.createElement(MobileView, {
        problemId: 170,
        problemSlug: "ckad-pod-probe",
        problemContent: React.createElement("div", null, "Problem"),
        testcaseIds: [1],
        submissions: emptySubmissions,
        runtime: "k8s-cluster",
        terminalMode: "pty",
        gradingMode: "live_verify",
        isAuthenticated: false,
        isAnonymous: false,
        onAnonymousSessionStarted: vi.fn(),
      }),
    )
    expect(mobileLiveVerifyHtml).toContain(">Terminal<")
    expect(mobileLiveVerifyHtml).not.toContain(">Testcases<")

    const mobileScriptHtml = renderWithTooltip(
      React.createElement(MobileView, {
        problemId: 1,
        problemSlug: "say-hello",
        problemContent: React.createElement("div", null, "Problem"),
        testcaseIds: [1, 2],
        submissions: emptySubmissions,
        runtime: "alpine-shell",
        terminalMode: "pty",
        gradingMode: "script",
        isAuthenticated: false,
        isAnonymous: false,
        onAnonymousSessionStarted: vi.fn(),
      }),
    )
    expect(mobileScriptHtml).toContain(">Terminal &amp; Tests<")
  })

  it("keeps LiveVerifyResults header and progress bar shrink-0 when bounded inside max-h-48 overflow-y-auto", () => {
    const html = renderToStaticMarkup(
      React.createElement(LiveVerifyResults, {
        result: {
          passed: false,
          score: 5,
          max_score: 10,
          checks: [
            { name: "Check 1", passed: true, weight: 5 },
            { name: "Check 2", passed: false, weight: 5, message: "Missing" },
          ],
        },
        submissionId: 12,
        problemSlug: "grep-basics",
        className: "max-h-48 overflow-y-auto",
      }),
    )

    expect(html).toContain(
      "flex shrink-0 flex-wrap items-center justify-between gap-2",
    )
    const progressBarTag = getTagWithAttribute(html, 'role="progressbar"')
    expect(progressBarTag).toContain("shrink-0")
    expect(progressBarTag).toContain("h-2")
  })
})

describe("ExamWorkspace terminal pane height and overflow chain", () => {
  const sampleQuestion = {
    id: 101,
    attemptId: 7,
    position: 1,
    problemId: 1,
    problemSlug: "grep-basics",
    domainSlug: "text-processing",
    domainTitle: "Text Processing",
    title: "Find error lines",
    description: "Use grep to filter matching lines.",
    difficulty: "easy" as const,
    runtime: "linux-container" as const,
    hasEditorial: false,
    weight: 10,
    maxPoints: 10,
    earnedPoints: 0,
    passed: false,
    progress: {
      questionId: 101,
      submissionId: null,
      earnedPoints: 0,
      passed: false,
      grading: false,
      notGraded: false,
      scriptFailure: false,
      leftOut: false,
      latestAnswer: null,
    },
    flagged: false,
    submissionId: null,
    terminalMode: "pty" as const,
    gradingMode: "live_verify" as const,
    publicTestcaseIds: [1],
    serializedBody: {
      compiledSource: "",
      scope: {},
      frontmatter: {},
    },
  }

  it("locks the desktop exam workspace and right terminal pane within viewport height without min-h-[600px] or min-h-80", () => {
    const html = renderWithTooltip(
      React.createElement(ExamWorkspace, {
        attemptId: 7,
        examTitle: "LFCS Mock Exam",
        passingScore: 70,
        expiresAtIso: "2026-12-14T12:00:00Z",
        serverNowIso: "2026-12-14T11:00:00Z",
        initialQuestions: [sampleQuestion],
        userId: "user-1",
        isAnonymous: false,
      }),
    )

    expect(html).toContain(
      "flex h-[calc(100dvh-3.5rem-1px)] min-h-0 w-full flex-col overflow-hidden bg-background",
    )
    // Blocker 1: < lg Problem Statement never shrinks/collapses, while >= lg stays flex-bounded with internal scroll
    expect(html).toContain(
      "flex shrink-0 flex-col border-b border-neutral-200 lg:col-span-5 lg:min-h-0 lg:shrink lg:overflow-hidden lg:border-r lg:border-b-0 dark:border-neutral-800",
    )
    expect(html).toContain("px-4 py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto")
    // Blocker 2: < lg terminal pane keeps usable height even with LiveVerifyResults open, while >= lg stays viewport-locked
    expect(html).toContain(
      "flex h-[75dvh] min-h-[540px] shrink-0 flex-col gap-3 overflow-hidden p-3 lg:col-span-7 lg:h-auto lg:min-h-0 lg:flex-1",
    )
    expect(html).not.toContain("min-h-[600px]")
    expect(html).not.toContain("min-h-80")
    expect(html).not.toContain("h-[calc(100vh-3.5rem)]")
  })

  it("failure/edge path: renders empty markup safely when initialQuestions is empty", () => {
    const html = renderWithTooltip(
      React.createElement(ExamWorkspace, {
        attemptId: 7,
        examTitle: "Empty Mock Exam",
        passingScore: 70,
        expiresAtIso: "2026-12-14T12:00:00Z",
        serverNowIso: "2026-12-14T11:00:00Z",
        initialQuestions: [],
        userId: "user-1",
        isAnonymous: false,
      }),
    )

    expect(html).toBe("")
  })
})
