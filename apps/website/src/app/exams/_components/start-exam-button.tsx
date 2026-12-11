"use client"

import { Play } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { ImSpinner3 } from "react-icons/im"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"
import { startExamAttempt } from "@/lib/server/actions/exams"
import { cn } from "@/lib/utils"

export function StartExamButton({
  examSlug,
  isAuthenticated,
  label = "Start Exam",
  variant = "primary",
  className,
}: {
  examSlug: string
  isAuthenticated: boolean
  label?: string
  variant?: "primary" | "outline"
  className?: string
}) {
  const router = useRouter()
  const [starting, setStarting] = useState(false)

  async function handleStart() {
    if (starting) return
    setStarting(true)
    try {
      if (!isAuthenticated) {
        const anonResult = await authClient.signIn.anonymous()
        if (anonResult?.error) {
          toast.error("Could not start guest session", {
            description:
              anonResult.error.message ??
              "Please try again or sign in to start an exam.",
          })
          return
        }
      }

      const resp = await startExamAttempt({ examSlug })
      if (resp.status === "error") {
        toast.error("Could not start mock exam", {
          description: resp.message,
        })
        return
      }

      router.push(`/exams/${resp.attemptId}`)
    } catch {
      toast.error("Could not start mock exam", {
        description: "Something went wrong. Please try again.",
      })
    } finally {
      setStarting(false)
    }
  }

  return (
    <Button
      type="button"
      data-testid={`start-exam-${examSlug}`}
      disabled={starting}
      onClick={() => void handleStart()}
      variant={variant === "outline" ? "outline" : "default"}
      className={cn(
        "gap-2 font-semibold",
        variant === "primary"
          ? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-500 dark:bg-emerald-500 dark:text-neutral-950 dark:hover:bg-emerald-400"
          : "",
        className,
      )}
    >
      {starting ? (
        <>
          <ImSpinner3 className="size-4 animate-spin" />
          <span>Preparing Exam...</span>
        </>
      ) : (
        <>
          <Play className="size-4 fill-current" />
          <span>{label}</span>
        </>
      )}
    </Button>
  )
}
