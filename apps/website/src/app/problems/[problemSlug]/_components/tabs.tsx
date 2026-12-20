"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useEffect } from "react"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"

export interface ProblemPageTabItem {
  title: string
  value: string
  content: React.ReactNode
  scrollable?: boolean
}

export function ProblemPageTabs({
  tabs,
  defaultValue,
}: {
  tabs: ProblemPageTabItem[]
  defaultValue: string
}) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const searchParamsString = searchParams.toString()

  const requestedTab = searchParams.get("tab")
  const tab =
    requestedTab && tabs.some((t) => t.value === requestedTab)
      ? requestedTab
      : defaultValue

  useEffect(() => {
    for (const { value } of tabs) {
      const next = new URLSearchParams(searchParamsString)
      next.set("tab", value)
      router.prefetch(`${pathname}?${next.toString()}`)
    }
  }, [tabs, pathname, router, searchParamsString])

  function setTab(newTab: string) {
    const next = new URLSearchParams(searchParamsString)
    next.set("tab", newTab)
    router.replace(`${pathname}?${next.toString()}`)
  }

  return (
    <Tabs
      defaultValue={defaultValue}
      value={tab}
      onValueChange={setTab}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <TabsList className="w-full shrink-0">
        {tabs.map(({ title, value }) => (
          <TabsTrigger
            key={value}
            value={value}
            className="grow text-xs sm:text-sm"
          >
            {title}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map(({ value, content, scrollable = true }) => (
        <TabsContent
          key={value}
          value={value}
          className={cn(
            "min-h-0 flex-1 data-[state=active]:flex data-[state=active]:flex-col",
            scrollable ? "overflow-y-auto" : "overflow-hidden",
          )}
        >
          {content}
        </TabsContent>
      ))}
    </Tabs>
  )
}
