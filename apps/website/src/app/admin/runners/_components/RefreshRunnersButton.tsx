"use client"

import { RefreshCw } from "lucide-react"
import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function RefreshRunnersButton() {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function handleRefresh() {
    startTransition(() => {
      router.refresh()
    })
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={handleRefresh}
      aria-label="Refresh runner stats"
      data-testid="refresh-runners-button"
      className="gap-1.5"
    >
      <RefreshCw
        aria-hidden="true"
        className={cn("size-3.5", isPending && "animate-spin")}
      />
      <span>{isPending ? "Refreshing..." : "Refresh"}</span>
    </Button>
  )
}
