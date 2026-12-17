import { auth } from "@/lib/server/auth"
import { getProblemDifficulty, getProblemStatus } from "@/lib/server/problems"

import { ProblemLinkBase } from "."

export async function ProblemLink({
  slug,
  className,
}: {
  slug: string
  className?: string
}) {
  let difficulty: "easy" | "medium" | "hard" | undefined
  try {
    difficulty = await getProblemDifficulty(slug)
  } catch {
    difficulty = undefined
  }

  let status: "solved" | "attempted" | undefined
  try {
    const userId = (await auth())?.user?.id
    if (userId) {
      status = await getProblemStatus(slug, userId)
    }
  } catch {
    status = undefined
  }

  return (
    <ProblemLinkBase
      slug={slug}
      difficulty={difficulty}
      status={status}
      className={className}
    />
  )
}
