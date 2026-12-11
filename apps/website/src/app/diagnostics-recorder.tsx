"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useEffect, useRef } from "react"

import {
  pushDiagnosticBreadcrumb,
  startDiagnosticsRecorder,
} from "@/lib/client/diagnostics"

export default function DiagnosticsRecorder(): null {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const lastLocationRef = useRef<string | null>(null)

  useEffect(() => {
    const stop = startDiagnosticsRecorder()
    return () => {
      stop()
    }
  }, [])

  useEffect(() => {
    if (!pathname) return
    const query = searchParams.toString()
    const fullPath = query ? `${pathname}?${query}` : pathname
    if (lastLocationRef.current === fullPath) return
    lastLocationRef.current = fullPath

    pushDiagnosticBreadcrumb({
      category: "navigation",
      message: `Navigated to ${fullPath}`,
    })
  }, [pathname, searchParams])

  return null
}
