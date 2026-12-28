"use client"

import { Send, Settings2 } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { usePostHog } from "posthog-js/react"
import { useState, useSyncExternalStore } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import {
  PromptSettings,
  usePromptSettingsContext,
} from "@/app/settings/_components/prompt-settings"
import { CommandKey, ReturnKey } from "@/components/keys"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { EasyTooltip } from "@/components/ui/tooltip"
import { authClient } from "@/lib/auth-client"
import { clientOS } from "@/lib/client"
import { useAnswerDraft } from "@/lib/client/answer-draft"
import { setDiagnosticContext } from "@/lib/client/diagnostics"
import { markNewlyCreatedSubmission } from "@/lib/client/problem-status-sync"
import { trackEvent } from "@/lib/client/telemetry"
import { buildWorkspaceHref } from "@/lib/problem-navigation"
import { newSubmission } from "@/lib/server/actions/new-submission"
import { cn } from "@/lib/utils"

function subscribeNoop(): () => void {
  return () => {}
}

function getClientOsSnapshot() {
  return clientOS()
}

function getServerOsSnapshot() {
  return "unknown" as const
}

export function SubmitPrompt({
  problemId,
  problemSlug,
  userId,
  isAuthenticated,
  isAnonymous,
  onAnonymousSessionStarted,
}: {
  problemId: number
  problemSlug: string
  userId: string | null
  isAuthenticated: boolean
  isAnonymous: boolean
  onAnonymousSessionStarted?: () => void
}) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  const posthog = usePostHog()

  const {
    key: draftKey,
    text: input,
    setText: setInput,
  } = useAnswerDraft(String(problemId), userId, isAnonymous)
  const [submitting, setSubmitting] = useState(false)
  const os = useSyncExternalStore(
    subscribeNoop,
    getClientOsSnapshot,
    getServerOsSnapshot,
  )

  const [dialogOpen, setDialogOpen] = useState(false)

  async function handleSubmit() {
    if (input.trim() === "") {
      toast.error("Enter a command to submit")
      return
    }
    setSubmitting(true)
    try {
      if (!isAuthenticated) {
        const anonResult = await authClient.signIn.anonymous()
        if (anonResult?.error) {
          toast.error("Could not start guest session", {
            description:
              anonResult.error.message ??
              "Please try again or sign in to submit.",
          })
          return
        }
        onAnonymousSessionStarted?.()
      }

      posthog.capture("submission", {
        problemSlug,
      })
      trackEvent("submission.submit", {
        problemSlug,
      })
      const resp = await newSubmission({
        problemId,
        input,
      })
      if (!resp) {
        toast.error("Failed to submit command", {
          description:
            "Check your input or wait for pending submissions to finish.",
        })
        return
      }
      if ("error" in resp) {
        toast.error(
          resp.error === "rate_limited"
            ? "Rate limit reached"
            : "Submission not supported",
          {
            description: resp.message,
          },
        )
        return
      }
      setInput("")
      markNewlyCreatedSubmission(resp.submissionId)
      setDiagnosticContext({
        problemSlug,
        lastSubmissionId: resp.submissionId,
      })
      router.replace(
        buildWorkspaceHref(pathname, searchParams, {
          tab: "submissions",
          submission: resp.submissionId,
        }),
      )
    } catch {
      toast.error("Failed to submit command", {
        description: "Something went wrong. Please try again.",
      })
    } finally {
      setSubmitting(false)
    }
  }

  const { multiline } = usePromptSettingsContext()
  const hasDesktopShortcut = ["windows", "linux", "mac"].includes(os)

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/50 p-3 shadow-xs">
      <Textarea
        value={input}
        onChange={(e) => setInput(e.target.value)}
        disabled={submitting}
        placeholder={
          multiline
            ? "Write your shell script or command..."
            : "Enter your shell command..."
        }
        aria-label="Shell command submission"
        data-answer-draft={draftKey}
        className={cn(
          "border-border bg-background font-geist-mono text-sm shadow-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40",
          multiline
            ? "min-h-24 resize-y py-2.5"
            : "h-10 min-h-10 resize-none py-2",
        )}
        onKeyDown={async (e) => {
          if (submitting) return
          if (e.key === "Enter") {
            if (
              (os === "windows" && e.ctrlKey) ||
              (os === "mac" && e.metaKey) ||
              (os === "linux" && e.ctrlKey)
            ) {
              e.preventDefault()
              await handleSubmit()
            } else if (!multiline) {
              e.preventDefault()
            }
          }
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground select-none">
          {hasDesktopShortcut ? (
            <>
              <span>Submit with</span>
              <span className="inline-flex items-center gap-0.5 rounded border border-border bg-muted/70 px-1.5 py-0.5 font-geist-mono text-[11px] text-foreground/80">
                <CommandKey />
                <span>+</span>
                <ReturnKey />
              </span>
            </>
          ) : (
            <span>{multiline ? "Multiline mode" : "Single-line mode"}</span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <EasyTooltip dontInterceptClick tip="Prompt settings">
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Prompt settings"
                  className="size-8 shrink-0"
                >
                  <Settings2 className="size-4" />
                </Button>
              </DialogTrigger>
            </EasyTooltip>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Prompt Settings</DialogTitle>
                <DialogDescription className="text-muted-foreground">
                  Configure the submission prompt.
                </DialogDescription>
              </DialogHeader>
              <PromptSettings />
            </DialogContent>
          </Dialog>

          <Button
            type="button"
            size="sm"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="h-8 gap-1.5 px-3.5"
          >
            {submitting ? (
              <>
                <ImSpinner3 className="size-3.5 animate-spin" />
                <span>Submitting...</span>
              </>
            ) : (
              <>
                <Send className="size-3.5" />
                <span>Submit</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
