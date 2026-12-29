import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  assembleExamQuestions,
  candidatePriorityTier,
  computeExamScore,
  computeQuestionPoints,
  formatCountdown,
  formatElapsedDuration,
  getAllExamTemplates,
  getExamTemplateBySlug,
  getExamTemplatesByTrack,
  gradeExamAnswer,
  resolveExamTemplateCatalog,
  scoreExamQuestion,
  SCRIPT_FAILURE,
  type ExamAnswerTestcase,
  type ExamProblemCandidate,
  type ExamTemplate,
} from "@/lib/exams"
import { getTrackBySlug, type CertificationTrack } from "@/lib/tracks"

// ─── Server action test mocks ────────────────────────────────────────────────

const authMock = vi.fn()
const getProblemsMock = vi.fn<() => Promise<Array<string>>>()
const getProblemInfoMock = vi.fn()
const getWikiMetadataMock = vi.fn()

// Simple stateful mock DB rows for server action tests
type Row = Record<string, unknown>
const selectQueue: Array<Array<Row>> = []
const updateReturningQueue: Array<Array<Row>> = []
const updateCalls: Array<{ table: unknown; setValues: Row }> = []
const insertCalls: Array<{ table: unknown; values: unknown }> = []

function createSelectChain() {
  const result = () => Promise.resolve(selectQueue.shift() ?? [])
  const chain: Record<string, unknown> = {
    from: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => result()),
    then: (
      onFulfilled?: (val: Array<Row>) => unknown,
      onRejected?: (err: unknown) => unknown,
    ) => result().then(onFulfilled, onRejected),
  }
  return chain
}

const mockTx = {
  insert: vi.fn((table: unknown) => ({
    values: vi.fn((values: unknown) => {
      insertCalls.push({ table, values })
      return {
        returning: vi.fn(async () => [{ id: 777 }]),
      }
    }),
  })),
}

const mockDb = {
  select: vi.fn(() => createSelectChain()),
  update: vi.fn((table: unknown) => ({
    set: vi.fn((setValues: Row) => {
      updateCalls.push({ table, setValues })
      const whereRes = () => Promise.resolve(updateReturningQueue.shift() ?? [])
      return {
        where: vi.fn(() => {
          const obj: Record<string, unknown> = {
            returning: vi.fn(() => whereRes()),
            then: (
              onFulfilled?: (val: Array<Row>) => unknown,
              onRejected?: (err: unknown) => unknown,
            ) => Promise.resolve([]).then(onFulfilled, onRejected),
          }
          return obj
        }),
      }
    }),
  })),
  transaction: vi.fn(
    async <T>(fn: (tx: typeof mockTx) => Promise<T>): Promise<T> => fn(mockTx),
  ),
}

vi.mock("@/db", () => ({
  db: mockDb,
}))

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/lib/server/problems", () => ({
  getProblems: getProblemsMock,
  getProblemInfo: getProblemInfoMock,
}))

vi.mock("@/lib/server/wiki", () => ({
  getWikiMetadata: getWikiMetadataMock,
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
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

const { ExamTemplateCard } =
  await import("@/app/exams/_components/exam-template-card")

const {
  finishExamAttempt,
  getExamAttempt,
  getExamProgress,
  startExamAttempt,
  toggleExamQuestionFlag,
} = await import("@/lib/server/actions/exams")

beforeEach(() => {
  vi.clearAllMocks()
  selectQueue.length = 0
  updateReturningQueue.length = 0
  updateCalls.length = 0
  insertCalls.length = 0
  authMock.mockResolvedValue({
    user: {
      id: "user-1",
      name: "Alice",
      username: "alice",
      isAnonymous: false,
    },
  })
  getWikiMetadataMock.mockResolvedValue(null)
})

// ─── Pure Helper Tests ───────────────────────────────────────────────────────

describe("exam templates", () => {
  it("defines lfcs-full-mock, lfcs-quick-mock (67%) and ckad-full-mock, ckad-quick-mock (66%)", () => {
    const templates = getAllExamTemplates()
    expect(templates.map((t) => t.slug)).toEqual([
      "lfcs-full-mock",
      "lfcs-quick-mock",
      "ckad-full-mock",
      "ckad-quick-mock",
    ])

    const full = getExamTemplateBySlug("lfcs-full-mock")
    expect(full).toBeDefined()
    expect(full?.durationMinutes).toBe(120)
    expect(full?.durationSeconds).toBe(7200)
    expect(full?.questionCount).toBe(15)
    expect(full?.passingScore).toBe(67)

    const quick = getExamTemplateBySlug("lfcs-quick-mock")
    expect(quick).toBeDefined()
    expect(quick?.durationMinutes).toBe(45)
    expect(quick?.durationSeconds).toBe(2700)
    expect(quick?.questionCount).toBe(6)
    expect(quick?.passingScore).toBe(67)

    const ckadFull = getExamTemplateBySlug("ckad-full-mock")
    expect(ckadFull).toBeDefined()
    expect(ckadFull?.durationMinutes).toBe(120)
    expect(ckadFull?.durationSeconds).toBe(7200)
    expect(ckadFull?.questionCount).toBe(15)
    expect(ckadFull?.passingScore).toBe(66)
    expect(ckadFull?.domainQuestionTargets).toEqual({
      "application-design-and-build": 3,
      "application-deployment": 3,
      "application-observability": 3,
      "application-environment-config-security": 3,
      "services-and-networking": 3,
    })

    const ckadQuick = getExamTemplateBySlug("ckad-quick-mock")
    expect(ckadQuick).toBeDefined()
    expect(ckadQuick?.durationMinutes).toBe(45)
    expect(ckadQuick?.durationSeconds).toBe(2700)
    expect(ckadQuick?.questionCount).toBe(5)
    expect(ckadQuick?.passingScore).toBe(66)

    expect(getExamTemplateBySlug("does-not-exist")).toBeUndefined()
    expect(getExamTemplatesByTrack("lfcs").map((t) => t.slug)).toEqual([
      "lfcs-full-mock",
      "lfcs-quick-mock",
    ])
    expect(getExamTemplatesByTrack("ckad").map((t) => t.slug)).toEqual([
      "ckad-full-mock",
      "ckad-quick-mock",
    ])
    expect(getExamTemplatesByTrack("unknown-track")).toEqual([])
  })

  it("prioritizes k8s-cluster alongside linux-systemd and linux-container in candidatePriorityTier()", () => {
    expect(
      candidatePriorityTier({
        id: 201,
        slug: "ckad-pod-probes",
        runtime: "k8s-cluster",
        grading_mode: "live_verify",
      }),
    ).toBe(0)
    expect(
      candidatePriorityTier({
        id: 142,
        slug: "systemd-broken-service",
        runtime: "linux-systemd",
        grading_mode: "live_verify",
      }),
    ).toBe(0)
    expect(
      candidatePriorityTier({
        id: 104,
        slug: "lfcs-fix-broken-nginx",
        runtime: "linux-container",
        grading_mode: "live_verify",
      }),
    ).toBe(0)
    expect(
      candidatePriorityTier({
        id: 202,
        slug: "ckad-script-check",
        runtime: "k8s-cluster",
        grading_mode: "script",
      }),
    ).toBe(1)
    expect(
      candidatePriorityTier({
        id: 1,
        slug: "say-hello",
        runtime: "alpine-shell",
        grading_mode: "script",
      }),
    ).toBe(2)
  })

  it("resolves multi-track /exams templates dynamically by template.trackSlug (LFCS 67% + CKAD 66%)", () => {
    const lfcsTrack = getTrackBySlug("lfcs")!
    const ckadTrack: CertificationTrack = {
      slug: "ckad",
      code: "CKAD",
      title: "Certified Kubernetes Application Developer",
      shortTitle: "CKAD Certification Track",
      provider: "CNCF / Linux Foundation",
      description: "Hands-on Kubernetes application developer exam prep.",
      exam: {
        duration: "2 hours",
        format: "Performance-based (~15–20 tasks)",
        passingScore: 66,
        passingScoreLabel: "66% passing score",
        domainCountLabel: "5 official domains",
      },
      domains: [
        {
          slug: "application-design-and-build",
          name: "Application Design & Build",
          weight: 20,
          description: "Pods, images, jobs.",
          keyConcepts: [{ command: "kubectl run", summary: "Create pods" }],
          seriesSlugs: ["k8s-workloads-and-storage"],
          problemSlugs: ["ckad-pod-basics"],
        },
        {
          slug: "application-deployment",
          name: "Application Deployment",
          weight: 20,
          description: "Deployments and rollouts.",
          keyConcepts: [
            { command: "kubectl rollout", summary: "Manage rollouts" },
          ],
          seriesSlugs: ["k8s-deployments-and-packaging"],
          problemSlugs: ["ckad-rollout-fix"],
        },
        {
          slug: "application-observability",
          name: "Observability & Maintenance",
          weight: 15,
          description: "Probes and logs.",
          keyConcepts: [{ command: "kubectl logs", summary: "Inspect logs" }],
          seriesSlugs: ["k8s-observability-and-debugging"],
          problemSlugs: ["ckad-probes"],
        },
        {
          slug: "application-environment-config-security",
          name: "Config & Security",
          weight: 25,
          description: "ConfigMaps, Secrets, RBAC.",
          keyConcepts: [
            { command: "kubectl create secret", summary: "Manage secrets" },
          ],
          seriesSlugs: ["k8s-config-and-security"],
          problemSlugs: ["ckad-secret-mount"],
        },
        {
          slug: "services-and-networking",
          name: "Services & Networking",
          weight: 20,
          description: "Services, Ingress, NetworkPolicies.",
          keyConcepts: [
            { command: "kubectl expose", summary: "Expose workloads" },
          ],
          seriesSlugs: ["k8s-services-and-networking"],
          problemSlugs: ["ckad-network-policy"],
        },
      ],
    }

    const ckadTemplate: ExamTemplate = {
      slug: "ckad-full-mock",
      trackSlug: "ckad",
      title: "CKAD Full Mock Exam",
      shortTitle: "Full Mock Exam",
      badge: "Full Simulation",
      description: "2-hour CKAD simulation in live Kubernetes VMs.",
      durationMinutes: 120,
      durationSeconds: 7200,
      questionCount: 15,
      passingScore: 66,
      domainQuestionTargets: {
        "application-design-and-build": 3,
        "application-deployment": 3,
        "application-observability": 2,
        "application-environment-config-security": 4,
        "services-and-networking": 3,
      },
    }

    const registry: Record<string, CertificationTrack> = {
      lfcs: lfcsTrack,
      ckad: ckadTrack,
    }

    const catalog = resolveExamTemplateCatalog(
      [getExamTemplateBySlug("lfcs-full-mock")!, ckadTemplate],
      [
        "say-hello",
        "systemd-broken-service",
        "ckad-pod-basics",
        "ckad-rollout-fix",
        "ckad-probes",
      ],
      (slug) => registry[slug],
    )

    expect(catalog.resolvedTracks.map((t) => t.slug)).toEqual(["lfcs", "ckad"])
    expect(catalog.totalAvailableLabs).toBe(5)

    const [lfcsEntry, ckadEntry] = catalog.entries
    expect(lfcsEntry).toMatchObject({
      trackCode: "LFCS",
      syllabusHref: "/tracks/lfcs",
      syllabusLabel: "Study LFCS Syllabus",
      availableLabCount: 2,
    })
    expect(ckadEntry).toMatchObject({
      trackCode: "CKAD",
      syllabusHref: "/tracks/ckad",
      syllabusLabel: "Study CKAD Syllabus",
      availableLabCount: 3,
    })

    const ckadHtml = renderToStaticMarkup(
      React.createElement(ExamTemplateCard, {
        entry: ckadEntry!,
        isAuthenticated: false,
      }),
    )
    expect(ckadHtml).toContain("CKAD")
    expect(ckadHtml).toContain("66% pass")
    expect(ckadHtml).toContain('href="/tracks/ckad"')
    expect(ckadHtml).toContain("Study CKAD Syllabus")
    expect(ckadHtml).toContain("CKAD Domain Weights")
    expect(ckadHtml).toContain("Services &amp; Networking")
    expect(ckadHtml).not.toContain("LFCS")

    // Verify assembleExamQuestions prioritizes k8s-cluster live_verify labs (Tier 0)
    const assembledCkad = assembleExamQuestions(
      {
        ...ckadTemplate,
        questionCount: 1,
        domainQuestionTargets: {
          "application-design-and-build": 1,
          "application-deployment": 0,
          "application-observability": 0,
          "application-environment-config-security": 0,
          "services-and-networking": 0,
        },
      },
      {
        ...ckadTrack,
        domains: [
          {
            ...ckadTrack.domains[0]!,
            problemSlugs: ["ckad-script-fallback", "ckad-k8s-live"],
          },
          ...ckadTrack.domains.slice(1),
        ],
      },
      [
        {
          id: 210,
          slug: "ckad-script-fallback",
          runtime: "alpine-shell",
          grading_mode: "script",
        },
        {
          id: 211,
          slug: "ckad-k8s-live",
          runtime: "k8s-cluster",
          grading_mode: "live_verify",
        },
      ],
      "ckad-priority-seed",
    )
    expect(assembledCkad.map((q) => q.problemSlug)).toEqual(["ckad-k8s-live"])
  })
})

describe("assembleExamQuestions()", () => {
  const lfcsTrack = getTrackBySlug("lfcs")!
  const fullTemplate = getExamTemplateBySlug("lfcs-full-mock")!
  const quickTemplate = getExamTemplateBySlug("lfcs-quick-mock")!

  function buildFullCandidates(): Array<ExamProblemCandidate> {
    const allSlugs = Array.from(
      new Set(lfcsTrack.domains.flatMap((d) => d.problemSlugs)),
    )
    return allSlugs.map((slug, idx) => ({
      id: idx + 1,
      slug,
      runtime: slug.startsWith("lfcs-") ? "linux-container" : "alpine-shell",
      grading_mode: slug.startsWith("lfcs-") ? "live_verify" : "script",
    }))
  }

  it("assembles 15 unique questions for lfcs-full-mock with weights summing to 100 and honoring official 20/10/25/25/20 domain weights", () => {
    const candidates = buildFullCandidates()
    const assembled = assembleExamQuestions(
      fullTemplate,
      lfcsTrack,
      candidates,
      "seed-full-1",
    )

    expect(assembled).toHaveLength(15)

    // Zero duplicate slugs or problem IDs
    const slugs = assembled.map((q) => q.problemSlug)
    expect(new Set(slugs).size).toBe(15)

    // Positions are strictly 1..15
    expect(assembled.map((q) => q.position)).toEqual(
      Array.from({ length: 15 }, (_, i) => i + 1),
    )

    // Exact weight sum = 100
    const totalWeight = assembled.reduce((sum, q) => sum + q.weight, 0)
    expect(totalWeight).toBe(100)
    expect(
      assembled.every((q) => q.weight === q.maxPoints && q.weight > 0),
    ).toBe(true)

    // Domain weight totals match official 20/10/25/25/20
    const weightByDomain = new Map<string, number>()
    for (const q of assembled) {
      weightByDomain.set(
        q.domainSlug,
        (weightByDomain.get(q.domainSlug) ?? 0) + q.weight,
      )
    }
    expect(weightByDomain.get("essential-commands")).toBe(20)
    expect(weightByDomain.get("users-and-groups")).toBe(10)
    expect(weightByDomain.get("operations-and-deployment")).toBe(25)
    expect(weightByDomain.get("networking")).toBe(25)
    expect(weightByDomain.get("storage")).toBe(20)
  })

  it("assembles 6 unique questions for lfcs-quick-mock covering all 5 domains and summing to 100 points", () => {
    const candidates = buildFullCandidates()
    const assembled = assembleExamQuestions(
      quickTemplate,
      lfcsTrack,
      candidates,
      "seed-quick-1",
    )

    expect(assembled).toHaveLength(6)
    expect(new Set(assembled.map((q) => q.problemSlug)).size).toBe(6)
    expect(assembled.reduce((sum, q) => sum + q.weight, 0)).toBe(100)
    expect(new Set(assembled.map((q) => q.domainSlug)).size).toBe(5)
  })

  it("prefers linux-container / live_verify problems first within each domain", () => {
    const customTrack: CertificationTrack = {
      ...lfcsTrack,
      domains: [
        {
          slug: "domain-a",
          name: "Domain A",
          weight: 50,
          description: "A",
          keyConcepts: [{ command: "ls", summary: "ls" }],
          seriesSlugs: ["series-a"],
          problemSlugs: ["alpine-1", "alpine-2", "ubuntu-live-1", "alpine-3"],
        },
        {
          slug: "domain-b",
          name: "Domain B",
          weight: 50,
          description: "B",
          keyConcepts: [{ command: "ip", summary: "ip" }],
          seriesSlugs: ["series-b"],
          problemSlugs: ["alpine-4", "ubuntu-live-2", "alpine-5"],
        },
      ],
    }

    const candidates: Array<ExamProblemCandidate> = [
      {
        id: 1,
        slug: "alpine-1",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 2,
        slug: "alpine-2",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 3,
        slug: "alpine-3",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 4,
        slug: "ubuntu-live-1",
        runtime: "linux-container",
        grading_mode: "live_verify",
      },
      {
        id: 5,
        slug: "alpine-4",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 6,
        slug: "alpine-5",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 7,
        slug: "ubuntu-live-2",
        runtime: "linux-container",
        grading_mode: "live_verify",
      },
    ]

    const smallTemplate = {
      ...quickTemplate,
      questionCount: 2,
      domainQuestionTargets: { "domain-a": 1, "domain-b": 1 },
    }

    const assembled = assembleExamQuestions(
      smallTemplate,
      customTrack,
      candidates,
      "priority-seed",
    )

    expect(assembled.map((q) => q.problemSlug)).toEqual([
      "ubuntu-live-1",
      "ubuntu-live-2",
    ])
    expect(assembled.map((q) => q.weight)).toEqual([50, 50])
  })

  it("handles sparse/missing domain problems gracefully without duplicates and still sums weights to 100", () => {
    // Only 4 total problems across 2 domains (3 domains completely empty)
    const sparseCandidates: Array<ExamProblemCandidate> = [
      {
        id: 1,
        slug: "say-hello",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 26,
        slug: "dear-diary",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 3,
        slug: "disk-hog",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
      {
        id: 4,
        slug: "ghost-files",
        runtime: "alpine-shell",
        grading_mode: "script",
      },
    ]

    const assembled = assembleExamQuestions(
      fullTemplate,
      lfcsTrack,
      sparseCandidates,
      "sparse-seed",
    )

    expect(assembled).toHaveLength(4)
    expect(new Set(assembled.map((q) => q.problemSlug)).size).toBe(4)
    expect(assembled.reduce((sum, q) => sum + q.weight, 0)).toBe(100)
  })

  it("returns empty array when no matching problems are available", () => {
    const assembled = assembleExamQuestions(
      fullTemplate,
      lfcsTrack,
      [],
      "empty",
    )
    expect(assembled).toEqual([])
  })

  it("is deterministic for a given seed", () => {
    const candidates = buildFullCandidates()
    const runA = assembleExamQuestions(
      fullTemplate,
      lfcsTrack,
      candidates,
      "abc",
    )
    const runB = assembleExamQuestions(
      fullTemplate,
      lfcsTrack,
      candidates,
      "abc",
    )
    expect(runA).toEqual(runB)
  })
})

describe("computeQuestionPoints() & computeExamScore()", () => {
  it("computes partial live_verify credit proportionally and clamps within [0, weight]", () => {
    expect(
      computeQuestionPoints({
        weight: 10,
        verificationResult: {
          passed: false,
          score: 3,
          max_score: 5,
          checks: [],
        },
      }),
    ).toEqual({ earnedPoints: 6, passed: false })

    expect(
      computeQuestionPoints({
        weight: 7,
        verificationResult: {
          passed: true,
          score: 2,
          max_score: 2,
          checks: [],
        },
      }),
    ).toEqual({ earnedPoints: 7, passed: true })

    expect(
      computeQuestionPoints({
        weight: 8,
        verificationResult: {
          passed: false,
          score: 0,
          max_score: 4,
          checks: [],
        },
      }),
    ).toEqual({ earnedPoints: 0, passed: false })
  })

  it("computes binary pass/fail points for script-mode questions", () => {
    expect(
      computeQuestionPoints({ weight: 9, allTestcasesPassed: true }),
    ).toEqual({ earnedPoints: 9, passed: true })
    expect(
      computeQuestionPoints({ weight: 9, allTestcasesPassed: false }),
    ).toEqual({ earnedPoints: 0, passed: false })
  })

  it("enforces pass/fail boundary at 66% (FAIL) vs 67% (PASS) and aggregates per-domain scores", () => {
    const failQuestions = [
      {
        domainSlug: "essential-commands",
        domainTitle: "Essential Commands",
        earnedPoints: 20,
        maxPoints: 20,
        passed: true,
      },
      {
        domainSlug: "users-and-groups",
        domainTitle: "Users & Groups",
        earnedPoints: 10,
        maxPoints: 10,
        passed: true,
      },
      {
        domainSlug: "operations-and-deployment",
        domainTitle: "Operations & Deployment",
        earnedPoints: 20,
        maxPoints: 25,
        passed: false,
      },
      {
        domainSlug: "networking",
        domainTitle: "Networking",
        earnedPoints: 16,
        maxPoints: 25,
        passed: false,
      },
      {
        domainSlug: "storage",
        domainTitle: "Storage",
        earnedPoints: 0,
        maxPoints: 20,
        passed: false,
      },
    ]

    const score66 = computeExamScore(failQuestions, 67)
    expect(score66.totalScore).toBe(66)
    expect(score66.maxScore).toBe(100)
    expect(score66.percentage).toBe(66)
    expect(score66.passed).toBe(false)
    expect(score66.domainScores).toHaveLength(5)
    expect(score66.domainScores[2]).toEqual({
      domainSlug: "operations-and-deployment",
      domainTitle: "Operations & Deployment",
      earnedPoints: 20,
      maxPoints: 25,
      percentage: 80,
      questionsPassed: 0,
      questionsTotal: 1,
    })

    const passQuestions = failQuestions.map((q, idx) =>
      idx === 3 ? { ...q, earnedPoints: 17 } : q,
    )
    const score67 = computeExamScore(passQuestions, 67)
    expect(score67.totalScore).toBe(67)
    expect(score67.percentage).toBe(67)
    expect(score67.passed).toBe(true)
  })

  it("formats countdown and elapsed durations cleanly", () => {
    expect(formatCountdown(7200)).toBe("02:00:00")
    expect(formatCountdown(899)).toBe("14:59")
    expect(formatCountdown(0)).toBe("00:00")
    expect(formatCountdown(-5)).toBe("00:00")

    expect(formatElapsedDuration(45)).toBe("45s")
    expect(formatElapsedDuration(125)).toBe("2m 5s")
    expect(formatElapsedDuration(4500)).toBe("1h 15m")
  })
})

// ─── Server Action Ownership & Expiry Guard Tests ────────────────────────────

describe("gradeExamAnswer()", () => {
  const passed = { status: "finished", passed: true }
  const wrong = { status: "finished", passed: false }
  const running = { status: "running", passed: null }
  const offline = { status: "failed", passed: false }
  const byScript = { ...offline, scriptFailure: true }
  const grade = (
    ...testcases: Array<
      Pick<ExamAnswerTestcase, "status" | "passed"> &
        Partial<ExamAnswerTestcase>
    >
  ) =>
    gradeExamAnswer(
      1,
      testcases.map((testcase) => ({
        scriptFailure: false,
        verificationResult: null,
        ...testcase,
      })),
      10,
    )

  it("waits for every testcase, but knows an answer is wrong after one", () => {
    expect(grade()).toMatchObject({ state: "grading", wrong: false })
    expect(grade(passed, running)).toMatchObject({
      state: "grading",
      wrong: false,
    })
    expect(grade(wrong, running)).toMatchObject({
      state: "grading",
      wrong: true,
    })
    expect(grade(passed, passed)).toMatchObject({
      state: "graded",
      passed: true,
      earnedPoints: 10,
    })
    expect(grade(passed, wrong, offline)).toMatchObject({
      state: "graded",
      passed: false,
      earnedPoints: 0,
      passedCount: 1,
      notGradedCount: 1,
      totalCount: 3,
    })
  })

  it("gives partial credit for a live verification", () => {
    const verificationResult = {
      passed: false,
      score: 3,
      max_score: 5,
      checks: [],
    }
    expect(grade({ ...wrong, verificationResult })).toMatchObject({
      state: "graded",
      passed: false,
      earnedPoints: 6,
    })
  })

  it("remembers that the script may be why a testcase has no result", () => {
    expect(grade(passed, offline)).toMatchObject({
      state: "not_graded",
      scriptFailure: false,
    })
    expect(grade(passed, byScript)).toMatchObject({
      state: "not_graded",
      scriptFailure: true,
    })
    // It is being run again.
    expect(grade({ ...byScript, status: "pending" })).toMatchObject({
      state: "grading",
      scriptFailure: true,
    })
    expect(grade({ ...passed, scriptFailure: true })).toMatchObject({
      state: "graded",
      passed: true,
      scriptFailure: false,
    })
  })

  it.each([
    "runner 5f2c is stale",
    "runner reported unknown",
    "runner at capacity",
    "image pull failed: manifest unknown",
    "docker run failed (exit 125): no space left on device",
    "failed to prepare /home for unprivileged execution (exit 1): ",
    "failed to start: after the script started: ",
    "not the script's fault: fs snapshot failed: no daemon",
    "Submission 5 not found",
  ])("doesn't blame the learner for: %s", (error) => {
    expect(error).not.toMatch(SCRIPT_FAILURE)
  })

  it.each([
    "after the script started: fs snapshot timed out",
    'after the script started: Firecracker microVM "x" not found for snapshot',
    // From runners that don't say when the run failed.
    "fs snapshot failed: container is not running",
    "The result couldn't be delivered. This doesn't mean your answer is wrong.",
    "The result couldn't be saved. This doesn't mean your answer is wrong.",
  ])("knows the learner's script may have caused: %s", (error) => {
    expect(error).toMatch(SCRIPT_FAILURE)
  })
})

describe("scoreExamQuestion()", () => {
  const question = {
    submissionId: null,
    earnedPoints: 0,
    maxPoints: 10,
    passed: false,
  }
  const answer = (
    submissionId: number,
    state: "grading" | "graded" | "not_graded",
    earnedPoints = 0,
    scriptFailure = false,
  ) => ({
    submissionId,
    state,
    earnedPoints,
    passed: earnedPoints === 10,
    wrong: state === "graded" && earnedPoints < 10,
    scriptFailure,
    passedCount: 0,
    notGradedCount: 0,
    totalCount: 1,
  })
  const running = { ended: false, timeIsUp: false, liveEvaluation: false }
  const ended = { ...running, ended: true }
  const timeIsUp = { ...ended, timeIsUp: true }

  it("keeps the best answer, whichever order they are graded in", () => {
    for (const points of [
      [0, 6, 4],
      [6, 4, 0],
      [4, 0, 6],
    ]) {
      const answers = points.map((p, i) => answer(i + 1, "graded", p))
      expect(scoreExamQuestion(question, answers, timeIsUp)).toEqual({
        submissionId: points.indexOf(6) + 1,
        earnedPoints: 6,
        maxPoints: 10,
        passed: false,
        grading: false,
      })
    }
  })

  it("keeps points that were recorded by an older website", () => {
    const recorded = { ...question, submissionId: 5, earnedPoints: 6 }
    expect(
      scoreExamQuestion(recorded, [answer(7, "graded", 4)], timeIsUp),
    ).toMatchObject({ submissionId: 5, earnedPoints: 6 })
  })

  it("waits only for answers that can still change the result", () => {
    const grading = (answers: Array<ReturnType<typeof answer>>, when = ended) =>
      scoreExamQuestion(question, answers, when).grading
    expect(grading([])).toBe(false)
    expect(grading([answer(1, "graded")])).toBe(false)
    expect(grading([answer(1, "grading")])).toBe(true)
    expect(grading([answer(1, "grading")], running)).toBe(true)
    expect(grading([answer(1, "graded", 10), answer(2, "grading")])).toBe(false)
    // These are graded again automatically. During the exam, the page says so.
    expect(grading([answer(1, "not_graded")])).toBe(true)
    expect(grading([answer(1, "not_graded", 0, true)])).toBe(true)
    expect(grading([answer(1, "not_graded")], running)).toBe(false)
    expect(grading([], { ...ended, liveEvaluation: true })).toBe(true)
    expect(grading([answer(1, "grading")], timeIsUp)).toBe(false)
  })

  it("leaves a question out only if easyshell couldn't grade an answer", () => {
    const leftOut = { maxPoints: 0, earnedPoints: 0, passed: false }
    const points = (...answers: Array<ReturnType<typeof answer>>) =>
      scoreExamQuestion(question, answers, timeIsUp)
    expect(points(answer(1, "not_graded"))).toMatchObject(leftOut)
    expect(points(answer(1, "grading"))).toMatchObject(leftOut)
    expect(points(answer(1, "graded"), answer(2, "not_graded"))).toMatchObject(
      leftOut,
    )

    expect(points()).toMatchObject({ maxPoints: 10 })
    expect(points(answer(1, "graded"))).toMatchObject({ maxPoints: 10 })
    for (const state of ["not_graded", "grading"] as const) {
      expect(points(answer(1, state, 0, true))).toMatchObject({
        maxPoints: 10,
        earnedPoints: 0,
      })
    }
    expect(
      points(answer(1, "graded", 10), answer(2, "not_graded")),
    ).toMatchObject({ maxPoints: 10, earnedPoints: 10 })
  })

  it("doesn't count a question that was left out for or against the learner", () => {
    const domain = { domainSlug: "a", domainTitle: "A" }
    const score = computeExamScore(
      [
        { ...domain, earnedPoints: 7, maxPoints: 10, passed: false },
        { ...domain, earnedPoints: 0, maxPoints: 0, passed: false },
      ],
      70,
    )
    expect(score).toMatchObject({ percentage: 70, passed: true, maxScore: 10 })
    expect(score.domainScores[0]).toMatchObject({ questionsTotal: 1 })
  })
})

describe("exam server actions: auth, ownership, scoring & expiry guards", () => {
  it("rejects unauthenticated callers on all exam server actions", async () => {
    authMock.mockResolvedValue(null)

    expect(
      await startExamAttempt({ examSlug: "lfcs-quick-mock" }),
    ).toMatchObject({ status: "error", type: "not_authenticated" })
    expect(
      await toggleExamQuestionFlag({ attemptId: 1, questionId: 1 }),
    ).toMatchObject({ status: "error", type: "not_authenticated" })
    expect(await getExamProgress({ attemptId: 1 })).toMatchObject({
      status: "error",
      type: "not_authenticated",
    })
    expect(await finishExamAttempt({ attemptId: 1 })).toMatchObject({
      status: "error",
      type: "not_authenticated",
    })
    expect(await getExamAttempt({ attemptId: 1 })).toMatchObject({
      status: "error",
      type: "not_authenticated",
    })
  })

  it("blocks another user from viewing, flagging, checking, or finishing someone else's attempt", async () => {
    const otherAttempt = {
      id: 10,
      userId: "other-user",
      examSlug: "lfcs-quick-mock",
      trackSlug: "lfcs",
      title: "LFCS Quick Practice Exam",
      durationSeconds: 2700,
      passingScore: 67,
      startedAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() + 2640_000),
      submittedAt: null,
      status: "in_progress",
      totalScore: 0,
      maxScore: 100,
      domainScores: null,
    }

    selectQueue.push([otherAttempt])
    expect(await getExamAttempt({ attemptId: 10 })).toMatchObject({
      status: "error",
      type: "forbidden",
    })

    selectQueue.push([otherAttempt])
    expect(
      await toggleExamQuestionFlag({ attemptId: 10, questionId: 1 }),
    ).toMatchObject({ status: "error", type: "forbidden" })

    selectQueue.push([otherAttempt])
    expect(await getExamProgress({ attemptId: 10 })).toMatchObject({
      status: "error",
      type: "forbidden",
    })

    selectQueue.push([otherAttempt])
    expect(await finishExamAttempt({ attemptId: 10 })).toMatchObject({
      status: "error",
      type: "forbidden",
    })
  })

  it("rejects mutations once an exam attempt is expired", async () => {
    const expiredAttempt = {
      id: 30,
      userId: "user-1",
      examSlug: "lfcs-quick-mock",
      trackSlug: "lfcs",
      title: "LFCS Quick Practice Exam",
      durationSeconds: 2700,
      passingScore: 67,
      startedAt: new Date(Date.now() - 3600_000),
      expiresAt: new Date(Date.now() - 60_000),
      submittedAt: null,
      status: "in_progress",
      totalScore: 0,
      maxScore: 100,
      domainScores: null,
    }

    selectQueue.push([expiredAttempt])
    expect(
      await toggleExamQuestionFlag({ attemptId: 30, questionId: 1 }),
    ).toMatchObject({ status: "error", type: "not_in_progress" })
  })
})
