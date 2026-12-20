import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

// ── Import the SUT after mocks are registered ────────────────────────────────

const {
  CONCEPT_SLUGS,
  getAllConcepts,
  getConceptBySlug,
  getConceptsForProblem,
  getRelevantConceptsForProblem,
  isConceptSlug,
} = await import("@/lib/concepts")
const { serializeMdx } = await import("@/lib/server/mdx")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("concepts registry", () => {
  it("happy path: exposes the three core shell concepts with complete MDX quick-reference content", () => {
    const concepts = getAllConcepts()

    expect(concepts.map((c) => c.slug)).toEqual([
      "command-substitution",
      "chaining",
      "redirecting-output",
    ])
    expect(CONCEPT_SLUGS).toEqual([
      "command-substitution",
      "chaining",
      "redirecting-output",
    ])

    for (const concept of concepts) {
      expect(concept.title.length).toBeGreaterThan(0)
      expect(concept.summary.length).toBeGreaterThan(0)
      expect(concept.body).toContain("```bash")
      expect(concept.studyGuideSlug).toBe("lfcs-guide-essential-commands")
      expect(isConceptSlug(concept.slug)).toBe(true)
      expect(getConceptBySlug(concept.slug)).toEqual(concept)
    }
  })

  it("compiles every curated concept MDX body cleanly with syntax highlighting", async () => {
    for (const concept of getAllConcepts()) {
      const serialized = await serializeMdx(concept.body)
      expect(serialized.compiledSource).toContain("hljs language-bash")
    }
  })

  it("orders relevant concepts by tag overlap and falls back to all core concepts when no tags match", () => {
    const logConcepts = getConceptsForProblem(["logs", "files"])
    expect(logConcepts[0]?.slug).toBe("redirecting-output")

    const fallbackConcepts = getConceptsForProblem(["unknown-tag"])
    expect(fallbackConcepts.map((c) => c.slug)).toEqual([
      "command-substitution",
      "chaining",
      "redirecting-output",
    ])

    const emptyTagConcepts = getConceptsForProblem([])
    expect(emptyTagConcepts).toHaveLength(3)
  })

  it("skips unrelated shell-basics concepts on k8s-cluster, CKAD, and SRE labs", () => {
    expect(
      getRelevantConceptsForProblem({
        slug: "ckad-pod-liveness-probe",
        runtime: "k8s-cluster",
        tags: ["kubernetes", "pods"],
      }),
    ).toEqual([])

    expect(
      getRelevantConceptsForProblem({
        slug: "sre-nginx-502-bad-upstream",
        runtime: "linux-container",
        tags: ["nginx", "troubleshooting"],
      }),
    ).toEqual([])

    expect(
      getRelevantConceptsForProblem({
        slug: "say-hello",
        runtime: "alpine-shell",
        tags: ["shell-basics"],
      }),
    ).toHaveLength(3)
  })

  it("failure path: rejects unknown, malformed, and prototype-property slugs safely", () => {
    expect(getConceptBySlug("")).toBeNull()
    expect(getConceptBySlug("nonexistent-concept")).toBeNull()
    expect(getConceptBySlug("say-hello")).toBeNull()
    expect(getConceptBySlug("constructor")).toBeNull()
    expect(getConceptBySlug("__proto__")).toBeNull()
    expect(getConceptBySlug(null as unknown as string)).toBeNull()

    expect(isConceptSlug("nonexistent-concept")).toBe(false)
    expect(isConceptSlug("toString")).toBe(false)
  })
})
