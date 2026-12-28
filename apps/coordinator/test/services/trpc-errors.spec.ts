import { TRPCError } from "@trpc/server"
import { fetchRequestHandler } from "@trpc/server/adapters/fetch"
import { DrizzleQueryError } from "drizzle-orm"
import { describe, expect, it, vi } from "vitest"

const OUTPUT = "learner-output-7f3a"

function failedQuery(code = "22P02") {
  const cause = Object.assign(new Error(`invalid input: "${OUTPUT}"`), {
    name: "PostgresError",
    code,
    detail: OUTPUT,
  })
  return new DrizzleQueryError("insert into t values ($1)", [OUTPUT], cause)
}

vi.mock("../../src/env", () => ({
  env: { DATABASE_URL: "postgres://test", LOG_LEVEL: "silent" },
}))
vi.mock("../../src/db", () => ({
  db: {
    select: () => {
      throw failedQuery()
    },
  },
}))

const { appRouter } = await import("../../src/router")
const { databaseErrorCode, errorText, isUnstorableData } =
  await import("../../src/services/db-error")
const { logTrpcError } = await import("../../src/services/trpc-errors")

describe("errors from failed queries", () => {
  it("are described by their code only", () => {
    expect(errorText(failedQuery())).toBe("database error 22P02")
    expect(errorText(failedQuery().cause)).toBe("database error 22P02")
    expect(errorText(new Error("wrapped", { cause: failedQuery() }))).toBe(
      "database error 22P02",
    )
    expect(errorText(new DrizzleQueryError("select 1", []))).toBe(
      "database error unknown",
    )
  })

  it("leave other errors readable", () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    })
    expect(databaseErrorCode(refused)).toBeUndefined()
    expect(errorText(refused)).toBe("connect ECONNREFUSED")
    expect(errorText("plain")).toBe("plain")
  })

  it("only count as unstorable if the values are the problem", () => {
    for (const code of ["22P02", "22P05", "22021", "23503", "54000"]) {
      expect(isUnstorableData(failedQuery(code))).toBe(true)
    }
    for (const code of [
      "57P01",
      "53300",
      "40001",
      "08006",
      "CONNECT_TIMEOUT",
    ]) {
      expect(isUnstorableData(failedQuery(code))).toBe(false)
    }
    expect(isUnstorableData(new Error("22P02"))).toBe(false)
  })

  it("don't send or log the query's values", async () => {
    const log = { error: vi.fn() }
    const response = await fetchRequestHandler({
      endpoint: "",
      router: appRouter,
      req: new Request("http://coordinator/jobs.reportResult", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          job_id: "job-1",
          outcome: { status: "cancelled" },
        }),
      }),
      createContext: () => ({ actor: "runner" as const, runnerId: "r-1" }),
      onError: (failure) => logTrpcError(log, failure),
    })

    const body = await response.text()
    expect(response.status).toBe(500)
    expect(JSON.parse(body)).toMatchObject({
      error: {
        message: "database error 22P02",
        data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
      },
    })
    expect(body).not.toContain(OUTPUT)
    expect(log.error.mock.calls).toEqual([
      [
        { path: "jobs.reportResult", error: "database error 22P02" },
        "tRPC error",
      ],
    ])
  })

  it("don't hide what went wrong elsewhere", () => {
    const log = { error: vi.fn() }
    const error = new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "a bug",
    })
    logTrpcError(log, { error, path: "x" })
    expect(log.error).toHaveBeenCalledWith(
      { path: "x", err: error },
      "tRPC error",
    )
  })
})
