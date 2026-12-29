import { AlertCircle, LogIn, RefreshCw } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { Button } from "@/components/ui/button"
import type { ResultProblem } from "@/lib/client/result-problem"

const MESSAGES: Record<ResultProblem, { title: string; description: string }> =
  {
    updated: {
      title: "easyshell was just updated",
      description:
        "Reload the page to see your result. An answer you've typed is saved.",
    },
    "updated-unsaved-text": {
      title: "easyshell was just updated",
      description:
        "Reload the page to see your result. Copy anything you've typed on this page first.",
    },
    "signed-out": {
      title: "You're signed out",
      description:
        "Sign in with the same account, then open this submission from the Submissions tab to see your result. Guest results can't be recovered after signing out.",
    },
    error: {
      title: "Couldn't load your result",
      description:
        "This doesn't mean your answer is wrong. Reload the page to check again.",
    },
  }

export function ResultNotice({
  problem,
  inExam = false,
}: {
  problem: ResultProblem
  inExam?: boolean
}) {
  const pathname = usePathname()
  const { title, description } = MESSAGES[problem]

  return (
    <div
      role="alert"
      data-testid="submission-result-notice"
      className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <AlertCircle
        className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
        aria-hidden="true"
      />
      <div className="space-y-2.5">
        <div className="space-y-0.5">
          <p className="font-semibold">{title}</p>
          <p>
            {inExam && problem === "signed-out"
              ? "Sign in with the same account to get back to this exam. A guest's exam can't be recovered after signing out."
              : description}
          </p>
        </div>
        {problem === "signed-out" ? (
          <Button
            asChild
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 text-xs"
          >
            <Link href={`/login?callback=${pathname}`}>
              <LogIn className="size-3.5" aria-hidden="true" />
              <span>Sign in</span>
            </Link>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 text-xs"
            onClick={() => window.location.reload()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Reload page</span>
          </Button>
        )}
      </div>
    </div>
  )
}
