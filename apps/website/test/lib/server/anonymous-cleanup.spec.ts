import { describe, expect, it, vi } from "vitest"

import {
  ANONYMOUS_USER_RETENTION_MS,
  computeAnonymousCleanupCutoff,
  purgeAbandonedAnonymousUsers,
} from "@easyshell/db/anonymous-cleanup"
import {
  bookmarks,
  images,
  submissions,
  submissionTestcaseQueue,
  submissionTestcases,
  terminalSessionLogs,
  terminalSessionRunners,
  terminalSessions,
  users,
} from "@easyshell/db/schema"

type CleanupDb = Parameters<typeof purgeAbandonedAnonymousUsers>[0]

function buildMockDb({
  candidates,
  sessionIds = [],
  submissionIds = [],
}: {
  candidates: Array<{ id: string }>
  sessionIds?: Array<{ id: number }>
  submissionIds?: Array<{ id: number }>
}) {
  const deletedTables: unknown[] = []
  let transactionCalls = 0
  let selectLimitArg: number | undefined

  const tx = {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => ({
        where: vi.fn(async () => {
          if (table === terminalSessions) return sessionIds
          if (table === submissions) return submissionIds
          return []
        }),
      })),
    })),
    delete: vi.fn((table: unknown) => ({
      where: vi.fn(() => {
        deletedTables.push(table)
        const base = Promise.resolve([])
        return Object.assign(base, {
          returning: vi.fn(async () => candidates),
        })
      }),
    })),
  }

  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async (n: number) => {
            selectLimitArg = n
            return candidates
          }),
        })),
      })),
    })),
    transaction: vi.fn(
      async <T>(fn: (txArg: typeof tx) => Promise<T>): Promise<T> => {
        transactionCalls++
        return fn(tx)
      },
    ),
  }

  return {
    db: db as unknown as CleanupDb,
    deletedTables,
    getTransactionCalls: () => transactionCalls,
    getSelectLimitArg: () => selectLimitArg,
  }
}

describe("anonymous user cleanup query logic", () => {
  it("computes the default 48-hour retention cutoff accurately", () => {
    const now = new Date("2026-12-10T12:00:00.000Z")
    const cutoff = computeAnonymousCleanupCutoff(now)

    expect(ANONYMOUS_USER_RETENTION_MS).toBe(48 * 60 * 60 * 1000)
    expect(cutoff.toISOString()).toBe("2026-12-08T12:00:00.000Z")
  })

  it("returns empty purgedIds and skips the transaction when no abandoned anonymous users match", async () => {
    const mock = buildMockDb({ candidates: [] })

    const result = await purgeAbandonedAnonymousUsers(mock.db, {
      now: new Date("2026-12-10T12:00:00.000Z"),
      batchSize: 25,
    })

    expect(result).toEqual({ purgedIds: [] })
    expect(mock.getSelectLimitArg()).toBe(25)
    expect(mock.getTransactionCalls()).toBe(0)
    expect(mock.deletedTables).toHaveLength(0)
  })

  it("deletes dependent child rows in FK-safe order before removing anonymous user rows", async () => {
    const mock = buildMockDb({
      candidates: [{ id: "anon-old-1" }, { id: "anon-old-2" }],
      sessionIds: [{ id: 10 }, { id: 11 }],
      submissionIds: [{ id: 20 }],
    })

    const result = await purgeAbandonedAnonymousUsers(mock.db, {
      now: new Date("2026-12-10T12:00:00.000Z"),
    })

    expect(result).toEqual({ purgedIds: ["anon-old-1", "anon-old-2"] })
    expect(mock.getTransactionCalls()).toBe(1)
    expect(mock.deletedTables).toEqual([
      terminalSessionLogs,
      terminalSessionRunners,
      terminalSessions,
      submissionTestcaseQueue,
      submissionTestcases,
      submissions,
      bookmarks,
      images,
      users,
    ])
  })

  it("skips terminal session and submission child deletes when abandoned users have none", async () => {
    const mock = buildMockDb({
      candidates: [{ id: "anon-idle-1" }],
      sessionIds: [],
      submissionIds: [],
    })

    const result = await purgeAbandonedAnonymousUsers(mock.db, {
      now: new Date("2026-12-10T12:00:00.000Z"),
    })

    expect(result).toEqual({ purgedIds: ["anon-idle-1"] })
    expect(mock.deletedTables).toEqual([bookmarks, images, users])
  })
})
