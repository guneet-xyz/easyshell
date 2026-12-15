"use client"

import { ArrowRight, CheckCircle2, Terminal } from "lucide-react"
import Link from "next/link"
import { useRef, useState, type KeyboardEvent } from "react"

import { trackEvent } from "@/lib/client/telemetry"
import {
  resolveActiveTerminalScenario,
  resolveTerminalTabIndex,
  TERMINAL_PREVIEW_SCENARIOS,
  type TerminalScenario,
} from "@/lib/homepage"
import { cn } from "@/lib/utils"

interface TerminalPreviewProps {
  scenarios?: ReadonlyArray<TerminalScenario>
}

export function TerminalPreview({ scenarios }: TerminalPreviewProps) {
  const activeScenarios =
    scenarios && scenarios.length > 0 ? scenarios : TERMINAL_PREVIEW_SCENARIOS
  const [activeId, setActiveId] = useState<string>(activeScenarios[0]!.id)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const scenario = resolveActiveTerminalScenario(activeScenarios, activeId)

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex = resolveTerminalTabIndex(
      event.key,
      index,
      activeScenarios.length,
    )
    if (nextIndex === null) return
    event.preventDefault()
    const nextScenario = activeScenarios[nextIndex]
    if (nextScenario) {
      setActiveId(nextScenario.id)
      tabRefs.current[nextIndex]?.focus()
    }
  }

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-neutral-300 bg-neutral-950 text-neutral-100 shadow-xl shadow-neutral-900/10 dark:border-neutral-800 dark:shadow-2xl gruvbox:border-neutral-700">
      {/* Window chrome */}
      <div className="flex items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="size-3 shrink-0 rounded-full bg-red-500/85"
          />
          <span
            aria-hidden="true"
            className="size-3 shrink-0 rounded-full bg-amber-400/85"
          />
          <span
            aria-hidden="true"
            className="size-3 shrink-0 rounded-full bg-emerald-500/85"
          />
          <span className="ml-2 flex min-w-0 items-center gap-1.5 truncate font-geist-mono text-xs text-neutral-200">
            <Terminal
              aria-hidden="true"
              className="size-3.5 shrink-0 text-emerald-300"
            />
            <span className="truncate">sandbox@easyshell:{scenario.cwd}</span>
          </span>
        </div>
        <span className="shrink-0 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 font-geist-mono text-[11px] font-medium text-emerald-200">
          {scenario.runtimeLabel}
        </span>
      </div>

      {/* Scenario switcher tabs */}
      <div
        role="tablist"
        aria-label="Interactive shell challenge previews"
        className="flex flex-wrap gap-1.5 border-b border-neutral-800 bg-neutral-900/70 px-3 py-2"
      >
        {activeScenarios.map((item, index) => {
          const isActive = item.id === scenario.id
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[index] = el
              }}
              id={`terminal-preview-tab-${item.id}`}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              aria-controls={`terminal-preview-panel-${item.id}`}
              onClick={() => setActiveId(item.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "cursor-pointer rounded-md px-2.5 py-1.5 font-geist-mono text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:outline-none",
                isActive
                  ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/50"
                  : "text-neutral-300 hover:bg-neutral-800 hover:text-white",
              )}
            >
              {item.tabLabel}
            </button>
          )
        })}
      </div>

      {/* Terminal body */}
      <div
        id={`terminal-preview-panel-${scenario.id}`}
        role="tabpanel"
        aria-labelledby={`terminal-preview-tab-${scenario.id}`}
        className="space-y-4 p-5 font-geist-mono text-xs leading-relaxed sm:text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-sans text-sm font-semibold text-white">
              {scenario.problemTitle}
            </span>
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[11px] font-medium capitalize",
                scenario.difficulty === "easy" &&
                  "bg-emerald-500/20 text-emerald-200",
                scenario.difficulty === "medium" &&
                  "bg-amber-500/20 text-amber-200",
                scenario.difficulty === "hard" &&
                  "bg-rose-500/20 text-rose-200",
              )}
            >
              {scenario.difficulty}
            </span>
          </div>
          <Link
            href={`/problems/${scenario.problemSlug}`}
            prefetch={true}
            aria-label={`Try ${scenario.problemTitle} in live sandbox`}
            onClick={() => {
              trackEvent("landing.cta_click", {
                route: "/",
                problemSlug: scenario.problemSlug,
                properties: { cta: "preview_try_lab" },
              })
            }}
            className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 font-sans text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 hover:text-white"
          >
            Try this lab
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>

        <div className="space-y-2 rounded-lg border border-neutral-800 bg-black/65 p-4">
          <div className="flex items-start gap-2 break-all">
            <span className="shrink-0 text-emerald-300 select-none">$</span>
            <code className="text-white">{scenario.command}</code>
          </div>
          <div className="space-y-0.5 overflow-x-auto pt-1 text-neutral-200">
            {scenario.output.map((line, index) => (
              <div key={`${scenario.id}-${index}`} className="whitespace-pre">
                {line}
              </div>
            ))}
          </div>
        </div>

        {/* Grader summary */}
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/60 px-3.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-emerald-200">
            <span className="flex items-center gap-1.5">
              <CheckCircle2
                aria-hidden="true"
                className="size-4 shrink-0 text-emerald-300"
              />
              {scenario.gradingSummaryLabel}
            </span>
            <span className="text-emerald-300">
              {scenario.gradingMode === "live_verify"
                ? "live container verify"
                : "container graded"}
            </span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {scenario.checks.map((check) => (
              <span
                key={check}
                className="rounded border border-neutral-800 bg-neutral-950/90 px-2 py-0.5 text-[11px] text-neutral-200"
              >
                ✓ {check}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
