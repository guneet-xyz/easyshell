"use client"

import { ArrowUpRight, CheckCircle2, Terminal } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { cn } from "@/lib/utils"

interface TerminalScenario {
  id: string
  track: string
  problemTitle: string
  problemSlug: string
  difficulty: "easy" | "medium" | "hard"
  cwd: string
  command: string
  output: Array<string>
  passedCount: number
  totalCount: number
  checks: Array<string>
}

const SCENARIOS: Array<TerminalScenario> = [
  {
    id: "log-detective",
    track: "Log Detective",
    problemTitle: "Five Hundred Reasons",
    problemSlug: "five-hundred-reasons",
    difficulty: "medium",
    cwd: "~/logs",
    command:
      "awk '$9 == 500 {print $7}' access.log | sort | uniq -c | sort -rn | head -n 3",
    output: [
      "    412 /api/v2/timeline",
      "    128 /api/v2/checkout",
      "     37 /api/v2/upload",
    ],
    passedCount: 4,
    totalCount: 4,
    checks: ["stdout exact match", "exit code 0", "no extra files modified"],
  },
  {
    id: "text-surgery",
    track: "Text Surgery",
    problemTitle: "Top of the Pops",
    problemSlug: "top-of-the-pops",
    difficulty: "easy",
    cwd: "~/music",
    command: "sort plays.log | uniq -c | sort -rn | head -n 3",
    output: [
      "     94 Daft Punk - Digital Love",
      "     81 Radiohead - Reckoner",
      "     67 Boards of Canada - Roygbiv",
    ],
    passedCount: 4,
    totalCount: 4,
    checks: ["stdout exact match", "exit code 0", "all hidden testcases pass"],
  },
  {
    id: "talking-to-servers",
    track: "Talking to Servers",
    problemTitle: "Header Whisperer",
    problemSlug: "header-whisperer",
    difficulty: "medium",
    cwd: "~/api",
    command:
      "curl -sI http://localhost:4000/status | grep -i '^x-request-id:' | cut -d' ' -f2",
    output: ["req_8f92c4a1b0e7"],
    passedCount: 4,
    totalCount: 4,
    checks: ["live container daemon", "stdout exact match", "exit code 0"],
  },
]

export function TerminalPreview() {
  const [activeId, setActiveId] = useState<string>(SCENARIOS[0]!.id)
  const scenario =
    SCENARIOS.find((item) => item.id === activeId) ?? SCENARIOS[0]!

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-950 text-neutral-100 shadow-2xl dark:border-neutral-800">
      {/* Window chrome */}
      <div className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900/90 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="size-3 rounded-full bg-red-500/80" />
          <span className="size-3 rounded-full bg-amber-400/80" />
          <span className="size-3 rounded-full bg-emerald-500/80" />
          <span className="ml-2 flex items-center gap-1.5 font-geist-mono text-xs text-neutral-400">
            <Terminal className="size-3.5 text-emerald-400" />
            sandbox@easyshell:{scenario.cwd}
          </span>
        </div>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-geist-mono text-[11px] font-medium text-emerald-400">
          container: live
        </span>
      </div>

      {/* Scenario switcher tabs */}
      <div
        role="tablist"
        aria-label="Sample shell challenges"
        className="flex flex-wrap gap-1.5 border-b border-neutral-800/80 bg-neutral-900/40 px-3 py-2"
      >
        {SCENARIOS.map((item) => {
          const isActive = item.id === scenario.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveId(item.id)}
              className={cn(
                "rounded-md px-2.5 py-1 font-geist-mono text-xs transition-colors",
                isActive
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "text-neutral-400 hover:bg-neutral-800/80 hover:text-neutral-200",
              )}
            >
              {item.track}
            </button>
          )
        })}
      </div>

      {/* Terminal body */}
      <div className="space-y-4 p-5 font-geist-mono text-xs leading-relaxed sm:text-sm">
        <div className="flex items-center justify-between gap-2 text-xs text-neutral-400">
          <div className="flex items-center gap-2">
            <span className="font-sans font-medium text-neutral-200">
              {scenario.problemTitle}
            </span>
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[11px] capitalize",
                scenario.difficulty === "easy" &&
                  "bg-emerald-500/15 text-emerald-400",
                scenario.difficulty === "medium" &&
                  "bg-amber-500/15 text-amber-300",
                scenario.difficulty === "hard" &&
                  "bg-rose-500/15 text-rose-400",
              )}
            >
              {scenario.difficulty}
            </span>
          </div>
          <Link
            href={`/problems/${scenario.problemSlug}`}
            className="inline-flex items-center gap-1 font-sans text-xs text-emerald-400 transition-colors hover:text-emerald-300"
          >
            Try challenge
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>

        <div className="space-y-2 rounded-lg border border-neutral-800/90 bg-black/50 p-4">
          <div className="flex items-start gap-2 break-all">
            <span className="shrink-0 text-emerald-400 select-none">$</span>
            <code className="text-neutral-100">{scenario.command}</code>
          </div>
          <div className="space-y-0.5 pt-1 text-neutral-300">
            {scenario.output.map((line) => (
              <div key={line} className="whitespace-pre">
                {line}
              </div>
            ))}
          </div>
        </div>

        {/* Grader summary */}
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-300">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="size-4 text-emerald-400" />
              Passed {scenario.passedCount}/{scenario.totalCount} container
              testcases
            </span>
            <span className="text-emerald-400/80">graded in 0.4s</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {scenario.checks.map((check) => (
              <span
                key={check}
                className="rounded bg-neutral-950/70 px-2 py-0.5 text-[11px] text-neutral-300"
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
