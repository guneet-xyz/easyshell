"use client"

import { useEffect, useState } from "react"

import { ResultNotice } from "@/app/problems/[problemSlug]/_components/submissions/result-notice"
import { loadWithRetry } from "@/lib/client/load-with-retry"
import { loadPageData } from "@/lib/client/refresh-page"
import { recoverResult, type ResultProblem } from "@/lib/client/result-problem"
import { sleep } from "@/lib/utils"

const REFRESH_EVERY_MS = 3_000

/** Refreshes the report until it no longer includes this. */
export function RefreshWhileGrading({ attemptId }: { attemptId: number }) {
  const [problem, setProblem] = useState<ResultProblem | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        while (!cancelled) {
          await sleep(REFRESH_EVERY_MS)
          if (!cancelled) await loadWithRetry(loadPageData, () => cancelled)
        }
      } catch (error) {
        if (cancelled) return
        const newProblem = await recoverResult(error, `exam-${attemptId}`)
        if (!cancelled) setProblem(newProblem)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [attemptId])

  return problem ? <ResultNotice problem={problem} inExam /> : null
}
