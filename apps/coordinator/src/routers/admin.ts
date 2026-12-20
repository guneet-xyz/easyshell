import crypto from "node:crypto"
import { initTRPC, TRPCError } from "@trpc/server"
import { and, desc, eq, isNull, ne } from "drizzle-orm"
import { z } from "zod"

import { runnerCapabilities, runners } from "@easyshell/db/schema"

import type { Context } from "../context"
import { db } from "../db"
import { ExecutionModeSchema } from "../schemas"
import { UNASSIGNED_RUNNER_ID } from "../services/jobs"
import { getAllRunnerMemoryStats } from "../services/runner-memory-state"
import { encryptSecret } from "../services/secret"

const t = initTRPC.context<Context>().create()
const router = t.router
const procedure = t.procedure

const websiteProcedure = procedure.use(({ ctx, next }) => {
  if (ctx.actor !== "website")
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Website token required",
    })
  return next({ ctx })
})

const AdminCreateRunnerInputSchema = z.object({
  name: z.string().min(1).max(255),
  public_url: z.url(),
  region: z.string().max(64).optional(),
  labels: z.record(z.string(), z.string()).default({}),
  version: z.string().max(64).optional(),
  capabilities: z
    .array(
      z.object({
        mode: ExecutionModeSchema,
        concurrency: z.number().int().positive(),
      }),
    )
    .min(1),
})
const AdminCreateRunnerOutputSchema = z.object({
  runner_id: z.string(),
  runner_token: z.string(),
})

const AdminListRunnersOutputSchema = z.object({
  runners: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      public_url: z.string(),
      region: z.string().nullable(),
      labels: z.record(z.string(), z.string()),
      version: z.string().nullable(),
      status: z.enum([
        "active",
        "draining",
        "stale",
        "deregistered",
        "revoked",
      ]),
      last_seen_at: z.date(),
      revoked_at: z.date().nullable(),
      registered_at: z.date(),
      capabilities: z.array(
        z.object({
          mode: ExecutionModeSchema,
          concurrency: z.number().int().positive(),
        }),
      ),
      host_memory: z
        .object({
          mem_total_mb: z.number().int().nonnegative(),
          mem_available_mb: z.number().int().nonnegative(),
          effective_free_mem_mb: z.number().int().nonnegative(),
          min_free_mem_mb: z.number().int().nonnegative(),
        })
        .optional(),
    }),
  ),
})

const AdminRevokeRunnerInputSchema = z.object({ runner_id: z.string() })
const AdminRevokeRunnerOutputSchema = z.object({
  revoked: z.literal(true),
  runner_id: z.string(),
})

const AdminRotateRunnerTokenInputSchema = z.object({ runner_id: z.string() })
const AdminRotateRunnerTokenOutputSchema = z.object({
  runner_id: z.string(),
  runner_token: z.string(),
})

const AdminUpdateRunnerLabelsInputSchema = z.object({
  runner_id: z.string(),
  labels: z.record(z.string(), z.string()),
})
const AdminUpdateRunnerLabelsOutputSchema = z.object({
  runner_id: z.string(),
  labels: z.record(z.string(), z.string()),
})

function normalizeLabels(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string") {
      out[k] = v
    } else if (Array.isArray(v)) {
      const items = v.filter((x): x is string => typeof x === "string")
      if (items.length > 0) out[k] = items.join(",")
    } else if (v !== null && v !== undefined) {
      out[k] = String(v)
    }
  }
  return out
}

function issueRunnerToken(): {
  plaintext: string
  hash: string
  ciphertext: string
  nonce: string
} {
  const plaintext = crypto.randomBytes(32).toString("hex")
  const hash = crypto.createHash("sha256").update(plaintext).digest("hex")
  const { ciphertext, nonce } = encryptSecret(plaintext)
  return { plaintext, hash, ciphertext, nonce }
}

export const adminRouter = router({
  runners: router({
    create: websiteProcedure
      .input(AdminCreateRunnerInputSchema)
      .output(AdminCreateRunnerOutputSchema)
      .mutation(async ({ input }) => {
        const runnerId = crypto.randomUUID()
        const { plaintext, hash, ciphertext, nonce } = issueRunnerToken()
        await db.transaction(async (tx) => {
          await tx.insert(runners).values({
            id: runnerId,
            name: input.name,
            publicUrl: input.public_url,
            secretHash: hash,
            secretCiphertext: ciphertext,
            secretNonce: nonce,
            region: input.region,
            labels: input.labels,
            version: input.version,
          })
          for (const cap of input.capabilities) {
            await tx.insert(runnerCapabilities).values({
              runnerId,
              mode: cap.mode,
              concurrency: cap.concurrency,
            })
          }
        })
        return { runner_id: runnerId, runner_token: plaintext }
      }),
    list: websiteProcedure
      .output(AdminListRunnersOutputSchema)
      .query(async () => {
        const rows = await db
          .select()
          .from(runners)
          .where(ne(runners.id, UNASSIGNED_RUNNER_ID))
          .orderBy(desc(runners.registeredAt))
        const caps = await db.select().from(runnerCapabilities)
        const capsByRunner = new Map<
          string,
          Array<{ mode: "session" | "submission"; concurrency: number }>
        >()
        for (const c of caps) {
          const arr = capsByRunner.get(c.runnerId) ?? []
          arr.push({ mode: c.mode, concurrency: c.concurrency })
          capsByRunner.set(c.runnerId, arr)
        }
        const memoryByRunner = getAllRunnerMemoryStats()
        return {
          runners: rows.map((r) => {
            const mem = !r.revokedAt ? memoryByRunner.get(r.id) : undefined
            return {
              id: r.id,
              name: r.name,
              public_url: r.publicUrl,
              region: r.region,
              labels: normalizeLabels(r.labels),
              version: r.version,
              status: r.revokedAt ? ("revoked" as const) : r.status,
              last_seen_at: r.lastSeenAt,
              revoked_at: r.revokedAt,
              registered_at: r.registeredAt,
              capabilities: capsByRunner.get(r.id) ?? [],
              ...(mem
                ? {
                    host_memory: {
                      mem_total_mb: mem.mem_total_mb,
                      mem_available_mb: mem.mem_available_mb,
                      effective_free_mem_mb: mem.effective_free_mem_mb,
                      min_free_mem_mb: mem.min_free_mem_mb,
                    },
                  }
                : {}),
            }
          }),
        }
      }),
    revoke: websiteProcedure
      .input(AdminRevokeRunnerInputSchema)
      .output(AdminRevokeRunnerOutputSchema)
      .mutation(async ({ input }) => {
        await db
          .update(runners)
          .set({ revokedAt: new Date() })
          .where(
            and(eq(runners.id, input.runner_id), isNull(runners.revokedAt)),
          )
        return { revoked: true as const, runner_id: input.runner_id }
      }),
    rotateToken: websiteProcedure
      .input(AdminRotateRunnerTokenInputSchema)
      .output(AdminRotateRunnerTokenOutputSchema)
      .mutation(async ({ input }) => {
        const rows = await db
          .select({
            id: runners.id,
            status: runners.status,
            revokedAt: runners.revokedAt,
            secretHash: runners.secretHash,
          })
          .from(runners)
          .where(eq(runners.id, input.runner_id))
          .limit(1)
        const row = rows[0]
        if (!row)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "runner not found",
          })
        if (row.revokedAt)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "cannot rotate a revoked runner",
          })
        if (row.status === "deregistered")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "cannot rotate a deregistered runner",
          })
        const { plaintext, hash, ciphertext, nonce } = issueRunnerToken()
        const updated = await db
          .update(runners)
          .set({
            secretHash: hash,
            secretCiphertext: ciphertext,
            secretNonce: nonce,
          })
          .where(
            and(
              eq(runners.id, input.runner_id),
              isNull(runners.revokedAt),
              eq(runners.secretHash, row.secretHash),
            ),
          )
          .returning({ id: runners.id })
        if (updated.length === 0) {
          const recheck = await db
            .select({
              revokedAt: runners.revokedAt,
              secretHash: runners.secretHash,
            })
            .from(runners)
            .where(eq(runners.id, input.runner_id))
            .limit(1)
          const now = recheck[0]
          if (now?.revokedAt)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "cannot rotate a revoked runner",
            })
          if (now && now.secretHash !== row.secretHash)
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "token was rotated concurrently by another admin; refresh and try again",
            })
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "runner not found",
          })
        }
        return { runner_id: input.runner_id, runner_token: plaintext }
      }),
    updateLabels: websiteProcedure
      .input(AdminUpdateRunnerLabelsInputSchema)
      .output(AdminUpdateRunnerLabelsOutputSchema)
      .mutation(async ({ input }) => {
        const updated = await db
          .update(runners)
          .set({ labels: input.labels })
          .where(eq(runners.id, input.runner_id))
          .returning({ id: runners.id })
        if (updated.length === 0) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "runner not found",
          })
        }
        return { runner_id: input.runner_id, labels: input.labels }
      }),
  }),
})
