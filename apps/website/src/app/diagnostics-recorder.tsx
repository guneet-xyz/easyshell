"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useEffect } from "react"

import {
  inferProblemSlugFromPath,
  parseSubmissionIdFromSearch,
  setDiagnosticContext,
  startDiagnosticsRecorder,
} from "@/lib/client/diagnostics"

export default function DiagnosticsRecorder(): null {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  useEffect(() => {
    const stop = startDiagnosticsRecorder()
    return () => {
      stop()
    }
  }, [])

  useEffect(() => {
    if (!pathname) return
    const problemSlug = inferProblemSlugFromPath(pathname)
    const submissionId = parseSubmissionIdFromSearch(searchParams.toString())

    if (problemSlug) {
      setDiagnosticContext({
        problemSlug,
        ...(submissionId !== null ? { lastSubmissionId: submissionId } : {}),
      })
    } else if (!pathname.startsWith("/exams/")) {
      setDiagnosticContext({ problemSlug: null })
    }
  }, [pathname, searchParams])

  return null
}
