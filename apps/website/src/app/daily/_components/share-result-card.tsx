"use client"

import { useState } from "react"
import {
  PiCheckBold,
  PiCopySimpleDuotone,
  PiShareNetworkDuotone,
} from "react-icons/pi"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { trackEvent } from "@/lib/client/telemetry"

export function ShareResultCard({
  shareText,
  solved,
  problemSlug,
}: {
  shareText: string
  solved: boolean
  problemSlug?: string | null
}) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareText)
      setCopied(true)
      trackEvent("daily.share", {
        route: "/daily",
        problemSlug: problemSlug ?? null,
        properties: { solved },
      })
      toast.success("Daily result copied to clipboard")
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Could not copy to clipboard")
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-clash-display text-lg font-semibold">
          <PiShareNetworkDuotone className="size-5 text-emerald-600 dark:text-emerald-400" />
          <span>Share Result</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant={solved ? "default" : "outline"}
          className="gap-1.5"
          onClick={() => void handleCopy()}
        >
          {copied ? (
            <>
              <PiCheckBold className="size-4" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <PiCopySimpleDuotone className="size-4" />
              <span>Copy Summary</span>
            </>
          )}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-100 p-3 font-geist-mono text-xs whitespace-pre-wrap text-neutral-800 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-200">
        {shareText}
      </pre>
      {!solved ? (
        <p className="text-xs text-neutral-500">
          Solve today&apos;s challenge to mark your share card as Solved and
          extend your streak.
        </p>
      ) : null}
    </Card>
  )
}
