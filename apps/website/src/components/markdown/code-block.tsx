"use client"

import { Check, Copy } from "lucide-react"
import {
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react"

import { cn } from "@/lib/utils"

const LANGUAGE_CLASS_PATTERN = /\blanguage-([^\s]+)/

/**
 * Extracts the fence language name from a `<code>` element's `className`
 * (e.g. `"hljs language-json"` -> `"json"`, `"language-bash"` -> `"bash"`).
 */
export function extractCodeLanguage(className?: string): string | undefined {
  if (!className) return undefined
  const match = LANGUAGE_CLASS_PATTERN.exec(className)
  return match?.[1] || undefined
}

/**
 * Inspects a `<pre>` block's React child to locate the fence language label
 * attached to its inner `<code>` element.
 */
export function extractCodeLanguageFromChildren(
  children: ReactNode,
): string | undefined {
  if (!isValidElement<{ className?: string }>(children)) {
    return undefined
  }
  return extractCodeLanguage(children.props.className)
}

/**
 * Copies plain text via the Clipboard API, returning `false` cleanly if the
 * API is unavailable or permission is denied.
 */
export async function copyTextToClipboard(
  text: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined = typeof navigator !==
  "undefined"
    ? navigator.clipboard
    : undefined,
): Promise<boolean> {
  if (!clipboard || typeof clipboard.writeText !== "function") {
    return false
  }
  try {
    await clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function CodeBlock({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"pre">) {
  const preRef = useRef<HTMLPreElement>(null)
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [copied, setCopied] = useState(false)

  const language = extractCodeLanguageFromChildren(children)

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current)
      }
    }
  }, [])

  const handleCopy = async () => {
    const text = preRef.current?.textContent ?? ""
    if (!text) return
    const ok = await copyTextToClipboard(text)
    if (!ok) return

    setCopied(true)
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current)
    }
    resetTimerRef.current = setTimeout(() => {
      setCopied(false)
    }, 2000)
  }

  return (
    <div className="text-md group relative my-4">
      <div className="pointer-events-none absolute top-2 right-2 z-10 flex items-center gap-1.5">
        {language && (
          <span
            className={cn(
              "rounded border border-neutral-300/80 bg-neutral-100/90 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-neutral-700 opacity-75 backdrop-blur-xs transition-opacity select-none group-focus-within:opacity-100 group-hover:opacity-100 dark:border-neutral-700/80 dark:bg-neutral-900/90 dark:text-neutral-300",
              copied && "opacity-100",
            )}
          >
            {language}
          </span>
        )}
        <button
          type="button"
          onClick={handleCopy}
          aria-label={
            copied ? "Copied code to clipboard" : "Copy code to clipboard"
          }
          title={copied ? "Copied" : "Copy code"}
          className={cn(
            "pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded border border-neutral-300/80 bg-neutral-100/90 px-2 py-0.5 font-geist-mono text-[11px] font-medium text-neutral-700 opacity-75 backdrop-blur-xs transition-all group-hover:opacity-100 hover:border-neutral-400 hover:bg-neutral-200 hover:text-neutral-900 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none dark:border-neutral-700/80 dark:bg-neutral-900/90 dark:text-neutral-300 dark:hover:border-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-100",
            copied && "opacity-100",
          )}
        >
          {copied ? (
            <>
              <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="size-3" />
              <span className="sr-only sm:not-sr-only">Copy</span>
            </>
          )}
        </button>
      </div>
      <pre
        ref={preRef}
        className={cn(
          "overflow-x-auto rounded-md border border-neutral-200 bg-neutral-50 p-4 font-geist-mono text-sm leading-relaxed text-neutral-900 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100 gruvbox:border-neutral-700/80 [&>code]:block [&>code]:rounded-none [&>code]:border-0 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit dark:[&>code]:border-0 dark:[&>code]:bg-transparent dark:[&>code]:text-inherit",
          className,
        )}
        {...props}
      >
        {children}
      </pre>
    </div>
  )
}
