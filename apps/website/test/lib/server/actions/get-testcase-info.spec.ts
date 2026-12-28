import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const getSubmissionInfoMock = vi.fn().mockResolvedValue({
  submission: { id: 100, problemId: 1, userId: "u-1" },
  testcases: [],
})

const getProblemSlugFromIdMock = vi.fn().mockResolvedValue("sample-problem")
const getProblemInfoMock = vi.fn()

vi.mock("@/lib/server/actions/get-submission-info", () => ({
  getSubmissionInfo: getSubmissionInfoMock,
}))

vi.mock("@/lib/server/problems", () => ({
  getProblemSlugFromId: getProblemSlugFromIdMock,
  getProblemInfo: getProblemInfoMock,
}))

vi.mock("@easyshell/db/schema", () => ({
  submissions: { id: {}, input: {} },
  submissionTestcases: {
    submissionId: {},
    testcaseId: {},
    stdout: {},
    stderr: {},
    exitCode: {},
    fs: {},
    startedAt: {},
    finishedAt: {},
    passed: {},
    verificationResult: {},
  },
}))

const innerJoinSpy = vi.fn()

vi.mock("@/db", () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            innerJoin: innerJoinSpy,
          }),
        }),
      }),
    }),
  },
}))

// ─── SUT import (dynamic, after mocks) ──────────────────────────────────────
const { getTestcaseInfo } =
  await import("@/lib/server/actions/get-testcase-info")

const defaultDbRow = {
  input: "echo hello",
  stdout: "hello\n",
  stderr: "",
  exitCode: 0,
  fs: { "/tmp/out.txt": "hello\n" },
  startedAt: new Date("2026-01-01T00:00:00Z"),
  finishedAt: new Date("2026-01-01T00:00:01Z"),
  passed: true,
}

const defaultProblem = {
  id: 1,
  slug: "sample-problem",
  title: "Sample Problem",
  description: "A sample problem",
  difficulty: "easy" as const,
  tags: [],
  testcases: [
    {
      id: 1,
      public: true,
      expected_stdout: "hello\n",
      expected_stderr: "",
      expected_exit_code: 0,
      expected_fs: { "/tmp/out.txt": "hello\n" },
    },
    {
      id: 2,
      public: false,
      expected_stdout: "secret-stdout\n",
      expected_stderr: "secret-stderr\n",
      expected_exit_code: 42,
      expected_fs: { "/tmp/secret.txt": "top-secret" },
    },
  ],
}

beforeEach(() => {
  vi.clearAllMocks()
  getSubmissionInfoMock.mockResolvedValue({
    submission: { id: 100, problemId: 1, userId: "u-1" },
    testcases: [],
  })
  getProblemSlugFromIdMock.mockResolvedValue("sample-problem")
  getProblemInfoMock.mockResolvedValue(defaultProblem)
  innerJoinSpy.mockResolvedValue([defaultDbRow])
})

describe("getTestcaseInfo", () => {
  it("returns expected outputs for public testcases (public: true)", async () => {
    const result = await getTestcaseInfo({ submissionId: 100, testcaseId: 1 })

    expect(result).toEqual({
      input: "echo hello",
      stdout: "hello\n",
      stderr: "",
      exitCode: 0,
      fs: { "/tmp/out.txt": "hello\n" },
      passed: true,
      expected_stdout: "hello\n",
      expected_stderr: "",
      expected_exit_code: 0,
      expected_fs: { "/tmp/out.txt": "hello\n" },
    })
  })

  it("marks a testcase that could not be graded, so it isn't shown as a wrong answer", async () => {
    getSubmissionInfoMock.mockResolvedValue({
      submission: { id: 100, problemId: 1, userId: "u-1" },
      testcases: [
        { id: 1, status: "failed" },
        { id: 2, status: "finished", passed: true },
        { id: 3, status: "finished", passed: false },
      ],
    })

    expect(
      await getTestcaseInfo({ submissionId: 100, testcaseId: 1 }),
    ).toMatchObject({ notGraded: true, wrongCount: 1 })
    expect(
      await getTestcaseInfo({ submissionId: 100, testcaseId: 2 }),
    ).not.toHaveProperty("notGraded")
  })

  it("strips all expected outputs for private testcases (public: false)", async () => {
    const result = await getTestcaseInfo({ submissionId: 100, testcaseId: 2 })

    expect(result).toEqual({
      input: "echo hello",
      stdout: "hello\n",
      stderr: "",
      exitCode: 0,
      fs: { "/tmp/out.txt": "hello\n" },
      passed: true,
    })
    expect(result.expected_stdout).toBeUndefined()
    expect(result.expected_stderr).toBeUndefined()
    expect(result.expected_exit_code).toBeUndefined()
    expect(result.expected_fs).toBeUndefined()
    expect("expected_stdout" in result).toBe(false)
    expect("expected_stderr" in result).toBe(false)
    expect("expected_exit_code" in result).toBe(false)
    expect("expected_fs" in result).toBe(false)
  })

  it("fails closed when testcase.public is omitted / not strictly true", async () => {
    getProblemInfoMock.mockResolvedValueOnce({
      ...defaultProblem,
      testcases: [
        {
          id: 3,
          expected_stdout: "hidden\n",
          expected_stderr: "hidden-err\n",
          expected_exit_code: 1,
          expected_fs: { "/secret": "value" },
        },
      ],
    })

    const result = await getTestcaseInfo({ submissionId: 100, testcaseId: 3 })

    expect(result.expected_stdout).toBeUndefined()
    expect(result.expected_stderr).toBeUndefined()
    expect(result.expected_exit_code).toBeUndefined()
    expect(result.expected_fs).toBeUndefined()
    expect("expected_stdout" in result).toBe(false)
    expect("expected_stderr" in result).toBe(false)
    expect("expected_exit_code" in result).toBe(false)
    expect("expected_fs" in result).toBe(false)
  })

  it("throws when the testcase row is not found in the database", async () => {
    innerJoinSpy.mockResolvedValueOnce([])

    await expect(
      getTestcaseInfo({ submissionId: 100, testcaseId: 1 }),
    ).rejects.toThrow("Testcase not found")
  })

  it("propagates ownership check failures from getSubmissionInfo", async () => {
    getSubmissionInfoMock.mockRejectedValueOnce(
      new Error("Submission not found"),
    )

    await expect(
      getTestcaseInfo({ submissionId: 999, testcaseId: 1 }),
    ).rejects.toThrow("Submission not found")
    expect(innerJoinSpy).not.toHaveBeenCalled()
  })

  it("includes verificationResult when stored on a live_verify submission", async () => {
    const verificationResult = {
      passed: true,
      score: 2,
      max_score: 2,
      checks: [
        { name: "Service up", passed: true },
        { name: "Port open", passed: true },
      ],
    }
    innerJoinSpy.mockResolvedValueOnce([
      { ...defaultDbRow, verificationResult },
    ])

    const result = await getTestcaseInfo({ submissionId: 100, testcaseId: 1 })
    expect(result.verificationResult).toEqual(verificationResult)
  })

  it("returns archived historical testcase data cleanly instead of throwing when testcaseId is absent from current problem config", async () => {
    // Problem migrated to single-testcase live_verify; user opens historical script testcase #3.
    getProblemInfoMock.mockResolvedValueOnce({
      ...defaultProblem,
      grading_mode: "live_verify",
      testcases: [{ id: 1, public: true }],
    })
    innerJoinSpy.mockResolvedValueOnce([
      {
        ...defaultDbRow,
        input: "grep -i error /home/app.log",
        stdout: "ERROR: disk full\n",
        stderr: "",
        exitCode: 0,
        fs: { "/home/out.txt": "ERROR: disk full\n" },
        passed: false,
      },
    ])

    const result = await getTestcaseInfo({ submissionId: 100, testcaseId: 3 })

    expect(result).toEqual({
      input: "grep -i error /home/app.log",
      stdout: "ERROR: disk full\n",
      stderr: "",
      exitCode: 0,
      fs: { "/home/out.txt": "ERROR: disk full\n" },
      passed: false,
      archived: true,
    })
    expect("expected_stdout" in result).toBe(false)
    expect("expected_stderr" in result).toBe(false)
    expect("expected_exit_code" in result).toBe(false)
    expect("expected_fs" in result).toBe(false)
  })

  it("marks historical script Testcase #1 as archived after the problem migrates to live_verify", async () => {
    // Problem migrated to live_verify; Testcase #1 still exists in config as public: true,
    // but this DB row is a pre-migration script submission (no verificationResult, non-sentinel input).
    getProblemInfoMock.mockResolvedValueOnce({
      ...defaultProblem,
      grading_mode: "live_verify",
      testcases: [
        {
          id: 1,
          public: true,
          expected_stdout: "should-be-omitted",
          expected_stderr: "should-be-omitted",
          expected_exit_code: 0,
          expected_fs: { "/home/should-be-omitted": "nope" },
        },
      ],
    })
    innerJoinSpy.mockResolvedValueOnce([
      {
        ...defaultDbRow,
        input: "mv /home/old.txt /home/new.txt",
        stdout: "moved\n",
        stderr: "",
        exitCode: 0,
        fs: { "/home/new.txt": "hello world\n" },
        passed: true,
        verificationResult: null,
      },
    ])

    const result = await getTestcaseInfo({ submissionId: 100, testcaseId: 1 })

    expect(result).toEqual({
      input: "mv /home/old.txt /home/new.txt",
      stdout: "moved\n",
      stderr: "",
      exitCode: 0,
      fs: { "/home/new.txt": "hello world\n" },
      passed: true,
      archived: true,
    })
    expect("expected_stdout" in result).toBe(false)
    expect("expected_stderr" in result).toBe(false)
    expect("expected_exit_code" in result).toBe(false)
    expect("expected_fs" in result).toBe(false)
  })
})
