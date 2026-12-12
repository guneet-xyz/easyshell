"use server"

import type { RecentSubmissionItem } from "@/lib/profile-stats"
import { getUserByUsername } from "@/lib/server/auth"
import {
  getProfileSubmissionsPage,
  PROFILE_SUBMISSIONS_PAGE_SIZE,
  type SubmissionFilterStatus,
} from "@/lib/server/profile"

export interface GetProfileSubmissionsResult {
  success: boolean
  items: Array<RecentSubmissionItem>
  hasMore: boolean
  message?: string
}

export async function getProfileSubmissions({
  username,
  offset = 0,
  limit = PROFILE_SUBMISSIONS_PAGE_SIZE,
  status = "all",
}: {
  username: string
  offset?: number
  limit?: number
  status?: SubmissionFilterStatus
}): Promise<GetProfileSubmissionsResult> {
  if (!username || typeof username !== "string") {
    return {
      success: false,
      items: [],
      hasMore: false,
      message: "Invalid username.",
    }
  }

  const normalizedStatus: SubmissionFilterStatus =
    status === "passed" || status === "failed" ? status : "all"

  const user = await getUserByUsername(username)
  if (!user || user.isAnonymous) {
    return {
      success: false,
      items: [],
      hasMore: false,
      message: "User not found.",
    }
  }

  const page = await getProfileSubmissionsPage({
    userId: user.id,
    offset,
    limit,
    status: normalizedStatus,
  })

  return {
    success: true,
    items: page.items,
    hasMore: page.hasMore,
  }
}
