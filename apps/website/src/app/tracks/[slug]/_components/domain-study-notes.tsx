"use client"

import { BookOpen } from "lucide-react"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import type { TrackConcept } from "@/lib/tracks"

export function DomainStudyNotes({
  domainSlug,
  concepts,
}: {
  domainSlug: string
  concepts: ReadonlyArray<TrackConcept>
}) {
  if (concepts.length === 0) return null

  return (
    <Accordion type="single" collapsible className="w-full">
      <AccordionItem
        value={`notes-${domainSlug}`}
        className="rounded-xl border border-neutral-200/80 bg-neutral-50/70 px-4 dark:border-neutral-800/80 dark:bg-neutral-900/50"
      >
        <AccordionTrigger className="py-3 text-sm font-medium text-neutral-800 hover:no-underline dark:text-neutral-200">
          <span className="flex items-center gap-2">
            <BookOpen className="size-4 text-emerald-600 dark:text-emerald-400" />
            <span>Quick Study Notes &amp; Key Commands</span>
            <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 font-geist-mono text-[11px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
              {concepts.length}
            </span>
          </span>
        </AccordionTrigger>
        <AccordionContent>
          <ul className="grid gap-2.5 pt-1 sm:grid-cols-2">
            {concepts.map((concept) => (
              <li
                key={concept.command}
                className="flex flex-col gap-1 rounded-lg border border-neutral-200/80 bg-white px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-950/70"
              >
                <code className="font-geist-mono text-xs font-medium break-words text-emerald-700 dark:text-emerald-300">
                  {concept.command}
                </code>
                <span className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {concept.summary}
                </span>
              </li>
            ))}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
