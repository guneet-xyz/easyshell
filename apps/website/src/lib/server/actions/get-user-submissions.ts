"use server"

import { auth } from "@/lib/server/auth"
import { isKnownProblem } from "@/lib/server/problems"
import {
  DEFAULT_USER_SUBMISSIONS_LIMIT,
  getUserSubmissions,
  type UserSubmissionsPage,
} from "@/lib/server/queries"

export async function getMoreUserSubmissions({
  problemId,
  offset,
  limit = DEFAULT_USER_SUBMISSIONS_LIMIT,
}: {
  problemId: number
  offset: number
  limit?: number
}): Promise<UserSubmissionsPage> {
  const user = (await auth())?.user
  if (!user) {
    return { submissions: [], totalCount: 0, hasMore: false }
  }
  if (!(await isKnownProblem(problemId))) {
    return { submissions: [], totalCount: 0, hasMore: false }
  }

  return getUserSubmissions({
    problemId,
    userId: user.id,
    limit,
    offset,
  })
}
