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
  resolveExamTemplateCatalog,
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
  recordExamQuestionSubmission,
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

describe("exam server actions: auth, ownership, scoring & expiry guards", () => {
  it("rejects unauthenticated callers on all exam server actions", async () => {
    authMock.mockResolvedValue(null)

    expect(
      await startExamAttempt({ examSlug: "lfcs-quick-mock" }),
    ).toMatchObject({ status: "error", type: "not_authenticated" })
    expect(
      await toggleExamQuestionFlag({ attemptId: 1, questionId: 1 }),
    ).toMatchObject({ status: "error", type: "not_authenticated" })
    expect(
      await recordExamQuestionSubmission({
        attemptId: 1,
        questionId: 1,
        submissionId: 1,
      }),
    ).toMatchObject({ status: "error", type: "not_authenticated" })
    expect(await finishExamAttempt({ attemptId: 1 })).toMatchObject({
      status: "error",
      type: "not_authenticated",
    })
    expect(await getExamAttempt({ attemptId: 1 })).toMatchObject({
      status: "error",
      type: "not_authenticated",
    })
  })

  it("blocks another user from viewing, flagging, recording submissions, or finishing someone else's attempt", async () => {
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
    expect(
      await recordExamQuestionSubmission({
        attemptId: 10,
        questionId: 1,
        submissionId: 50,
      }),
    ).toMatchObject({ status: "error", type: "forbidden" })

    selectQueue.push([otherAttempt])
    expect(await finishExamAttempt({ attemptId: 10 })).toMatchObject({
      status: "error",
      type: "forbidden",
    })
  })

  it("rejects recording a submission belonging to another user or a different problem", async () => {
    const activeAttempt = {
      id: 20,
      userId: "user-1",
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
    const question = {
      id: 201,
      attemptId: 20,
      position: 1,
      problemId: 90,
      problemSlug: "lfcs-team-shared-directory",
      domainSlug: "users-and-groups",
      domainTitle: "Users & Groups",
      weight: 10,
      flagged: false,
      submissionId: null,
      earnedPoints: 0,
      maxPoints: 10,
      passed: false,
    }

    // Wrong owner on submission
    selectQueue.push(
      [activeAttempt],
      [question],
      [{ id: 500, userId: "someone-else", problemId: 90 }],
    )
    expect(
      await recordExamQuestionSubmission({
        attemptId: 20,
        questionId: 201,
        submissionId: 500,
      }),
    ).toMatchObject({ status: "error", type: "forbidden" })

    // Wrong problemId on submission
    selectQueue.push(
      [activeAttempt],
      [question],
      [{ id: 501, userId: "user-1", problemId: 999 }],
    )
    expect(
      await recordExamQuestionSubmission({
        attemptId: 20,
        questionId: 201,
        submissionId: 501,
      }),
    ).toMatchObject({ status: "error", type: "problem_mismatch" })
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
      await recordExamQuestionSubmission({
        attemptId: 30,
        questionId: 1,
        submissionId: 1,
      }),
    ).toMatchObject({ status: "error", type: "exam_expired" })

    selectQueue.push([expiredAttempt])
    expect(
      await toggleExamQuestionFlag({ attemptId: 30, questionId: 1 }),
    ).toMatchObject({ status: "error", type: "not_in_progress" })
  })

  it("records partial live_verify credit and preserves best score across re-evaluations", async () => {
    const activeAttempt = {
      id: 40,
      userId: "user-1",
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
    const question = {
      id: 401,
      attemptId: 40,
      position: 1,
      problemId: 91,
      problemSlug: "lfcs-fix-broken-nginx",
      domainSlug: "operations-and-deployment",
      domainTitle: "Operations & Deployment",
      weight: 10,
      flagged: false,
      submissionId: null,
      earnedPoints: 0,
      maxPoints: 10,
      passed: false,
    }

    // 1st attempt: 3 / 5 checks -> 6 / 10 pts
    selectQueue.push(
      [activeAttempt],
      [question],
      [{ id: 601, userId: "user-1", problemId: 91 }],
      [
        {
          testcaseId: 1,
          status: "finished",
          passed: false,
          verificationResult: {
            passed: false,
            score: 3,
            max_score: 5,
            checks: [],
          },
        },
      ],
    )

    const first = await recordExamQuestionSubmission({
      attemptId: 40,
      questionId: 401,
      submissionId: 601,
    })
    expect(first).toEqual({
      status: "success",
      questionId: 401,
      submissionId: 601,
      earnedPoints: 6,
      maxPoints: 10,
      passed: false,
      notGraded: false,
      latestEarnedPoints: 6,
      latestPassed: false,
      latestNotGraded: false,
    })
    expect(updateCalls).toHaveLength(1)
    expect(updateCalls[0]?.setValues).toEqual({
      submissionId: 601,
      earnedPoints: 6,
      passed: false,
    })

    // 2nd attempt scores lower (2 / 5 -> 4 pts): keeps best recorded score (6 pts)
    updateCalls.length = 0
    selectQueue.push(
      [activeAttempt],
      [{ ...question, submissionId: 601, earnedPoints: 6 }],
      [{ id: 602, userId: "user-1", problemId: 91 }],
      [
        {
          testcaseId: 1,
          status: "finished",
          passed: false,
          verificationResult: {
            passed: false,
            score: 2,
            max_score: 5,
            checks: [],
          },
        },
      ],
    )

    const second = await recordExamQuestionSubmission({
      attemptId: 40,
      questionId: 401,
      submissionId: 602,
    })
    expect(second).toEqual({
      status: "success",
      questionId: 401,
      submissionId: 601,
      earnedPoints: 6,
      maxPoints: 10,
      passed: false,
      notGraded: false,
      latestEarnedPoints: 4,
      latestPassed: false,
      latestNotGraded: false,
    })
    expect(updateCalls).toHaveLength(0)
  })

  it("tells an answer that couldn't be graded from a wrong one, without changing the score", async () => {
    const attempt = {
      id: 60,
      userId: "user-1",
      passingScore: 67,
      expiresAt: new Date(Date.now() + 2640_000),
      status: "in_progress",
    }
    const question = {
      id: 601,
      attemptId: 60,
      position: 1,
      problemId: 1,
      problemSlug: "say-hello",
      domainSlug: "essential-commands",
      domainTitle: "Essential Commands",
      weight: 10,
      submissionId: null,
      earnedPoints: 0,
      maxPoints: 10,
      passed: false,
    }
    const passed = { testcaseId: 1, status: "finished", passed: true }
    const wrong = { testcaseId: 2, status: "finished", passed: false }
    const notGraded = { testcaseId: 3, status: "failed", passed: false }

    for (const [testcases, expected] of [
      [[passed, notGraded], true],
      [[passed, wrong, notGraded], false],
      [[passed, wrong], false],
    ] as const) {
      selectQueue.push(
        [attempt],
        [question],
        [{ id: 801, userId: "user-1", problemId: 1 }],
        [...testcases],
      )
      expect(
        await recordExamQuestionSubmission({
          attemptId: 60,
          questionId: 601,
          submissionId: 801,
        }),
      ).toMatchObject({
        earnedPoints: 0,
        passed: false,
        notGraded: expected,
        latestNotGraded: expected,
      })

      selectQueue.push(
        [attempt],
        [
          { ...question, submissionId: 801 },
          { ...question, id: 602, position: 2 },
        ],
        testcases.map((testcase) => ({ submissionId: 801, ...testcase })),
      )
      expect(await getExamAttempt({ attemptId: 60 })).toMatchObject({
        questions: [{ notGraded: expected }, { notGraded: false }],
      })
    }

    // Retried after the exam recorded it: still no points, but not wrong.
    for (const status of ["running", "finished"]) {
      selectQueue.push(
        [attempt],
        [{ ...question, submissionId: 801 }],
        [{ submissionId: 801, status, passed: status === "finished" }],
      )
      expect(await getExamAttempt({ attemptId: 60 })).toMatchObject({
        questions: [{ notGraded: true, passed: false, earnedPoints: 0 }],
      })
    }
  })

  it("auto-finalizes expired in_progress attempts during getExamAttempt()", async () => {
    const startedAt = new Date(Date.now() - 3600_000)
    const expiresAt = new Date(Date.now() - 60_000)
    const expiredAttempt = {
      id: 50,
      userId: "user-1",
      examSlug: "lfcs-quick-mock",
      trackSlug: "lfcs",
      title: "LFCS Quick Practice Exam",
      durationSeconds: 2700,
      passingScore: 67,
      startedAt,
      expiresAt,
      submittedAt: null,
      status: "in_progress",
      totalScore: 0,
      maxScore: 100,
      domainScores: null,
    }
    const questions = [
      {
        id: 501,
        attemptId: 50,
        position: 1,
        problemId: 1,
        problemSlug: "say-hello",
        domainSlug: "essential-commands",
        domainTitle: "Essential Commands",
        weight: 70,
        flagged: false,
        submissionId: 701,
        earnedPoints: 70,
        maxPoints: 70,
        passed: true,
      },
      {
        id: 502,
        attemptId: 50,
        position: 2,
        problemId: 2,
        problemSlug: "disk-hog",
        domainSlug: "storage",
        domainTitle: "Storage",
        weight: 30,
        flagged: true,
        submissionId: null,
        earnedPoints: 0,
        maxPoints: 30,
        passed: false,
      },
    ]

    selectQueue.push([expiredAttempt], questions)
    updateReturningQueue.push([
      {
        ...expiredAttempt,
        status: "expired",
        submittedAt: expiresAt,
        totalScore: 70,
        maxScore: 100,
        domainScores: [
          {
            domainSlug: "essential-commands",
            domainTitle: "Essential Commands",
            earnedPoints: 70,
            maxPoints: 70,
            percentage: 100,
            questionsPassed: 1,
            questionsTotal: 1,
          },
          {
            domainSlug: "storage",
            domainTitle: "Storage",
            earnedPoints: 0,
            maxPoints: 30,
            percentage: 0,
            questionsPassed: 0,
            questionsTotal: 1,
          },
        ],
      },
    ])

    getProblemInfoMock.mockImplementation(async (slug: string) => ({
      id: slug === "say-hello" ? 1 : 2,
      slug,
      title: slug,
      description: "desc",
      difficulty: "easy",
      runtime: "alpine-shell",
      terminal_mode: "pty",
      grading_mode: "script",
      testcases: [{ id: 1, public: true }],
    }))

    const resp = await getExamAttempt({ attemptId: 50 })
    expect(resp.status).toBe("success")
    if (resp.status !== "success") return

    expect(resp.attempt.status).toBe("expired")
    expect(resp.attempt.totalScore).toBe(70)
    expect(resp.score.passed).toBe(true)
    expect(resp.score.percentage).toBe(70)
    expect(updateCalls).toHaveLength(1)
    expect(updateCalls[0]?.setValues).toMatchObject({
      status: "expired",
      totalScore: 70,
      maxScore: 100,
    })
  })
})
