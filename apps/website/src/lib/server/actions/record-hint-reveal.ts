"use server"

import { userHintReveals } from "@easyshell/db/schema"

import { db } from "@/db"
import { auth } from "@/lib/server/auth"
import {
  getProblemHintCount,
  getProblemSlugFromId,
  isKnownProblem,
} from "@/lib/server/problems"

export async function recordHintReveal({
  problemId,
  hintIndex,
}: {
  problemId: number
  hintIndex: number
}): Promise<{ recorded: boolean }> {
  const userId = (await auth())?.user.id
  if (!userId) return { recorded: false }

  if (!Number.isInteger(problemId) || !Number.isInteger(hintIndex)) {
    return { recorded: false }
  }
  if (hintIndex < 1) return { recorded: false }
  if (!(await isKnownProblem(problemId))) return { recorded: false }

  const slug = await getProblemSlugFromId(problemId)
  const hintCount = await getProblemHintCount(slug)
  if (hintIndex > hintCount) return { recorded: false }

  await db
    .insert(userHintReveals)
    .values({
      userId,
      problemId,
      hintIndex,
    })
    .onConflictDoNothing()

  return { recorded: true }
}
