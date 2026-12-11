"use client"

import "rrweb-player/dist/style.css"

import { useEffect, useMemo, useRef, useState } from "react"

function parseReplayEvents(
  raw: string,
): { events: unknown[]; error: null } | { events: null; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {
      events: null,
      error: "Attached replay payload is not valid JSON.",
    }
  }

  if (!Array.isArray(parsed) || parsed.length < 2) {
    return {
      events: null,
      error: "Replay contains fewer than 2 events and cannot be played back.",
    }
  }

  return { events: parsed, error: null }
}

export function ReplayPlayer({
  replayEventsJson,
}: {
  replayEventsJson: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const parsedResult = useMemo(
    () => parseReplayEvents(replayEventsJson),
    [replayEventsJson],
  )
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    const container = containerRef.current
    const events = parsedResult.events
    if (!container || !events) return

    let disposed = false
    let destroyPlayer: (() => void) | null = null

    container.innerHTML = ""

    void import("rrweb-player")
      .then((mod) => {
        if (disposed || !containerRef.current) return
        setLoadError(null)
        const RRWebPlayer = mod.default
        const width = Math.max(
          320,
          Math.min(760, containerRef.current.clientWidth || 640),
        )
        const height = Math.round(width * 0.6)

        const player = new RRWebPlayer({
          target: containerRef.current,
          props: {
            // rrweb-player validates the event objects internally at runtime.
            events: events as never,
            width,
            height,
            autoPlay: false,
            showController: true,
            skipInactive: true,
          },
        })

        destroyPlayer = () => {
          try {
            const destroyable = player as unknown as {
              $destroy?: () => void
            }
            if (typeof destroyable.$destroy === "function") {
              destroyable.$destroy()
            }
          } catch {
            // Ignore cleanup errors if DOM already unmounted.
          }
        }
      })
      .catch(() => {
        if (!disposed) {
          setLoadError("Failed to initialize rrweb replay player.")
        }
      })

    return () => {
      disposed = true
      destroyPlayer?.()
      if (container) {
        container.innerHTML = ""
      }
    }
  }, [parsedResult])

  const displayError = parsedResult.error ?? loadError

  if (displayError) {
    return (
      <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
        {displayError}
      </div>
    )
  }

  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200 bg-neutral-950 p-2 dark:border-neutral-800">
      <div ref={containerRef} className="min-h-[320px] w-full" />
    </div>
  )
}
