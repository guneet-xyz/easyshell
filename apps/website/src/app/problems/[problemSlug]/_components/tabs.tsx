"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useEffect } from "react"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

export function ProblemPageTabs({
  tabs,
  defaultValue,
}: {
  tabs: Array<{ title: string; value: string; content: React.ReactNode }>
  defaultValue: string
}) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const requestedTab = searchParams.get("tab")
  const tab =
    requestedTab && tabs.some((t) => t.value === requestedTab)
      ? requestedTab
      : defaultValue

  useEffect(() => {
    for (const { value } of tabs) {
      router.prefetch(`${pathname}?tab=${value}`)
    }
  }, [tabs, pathname, router])

  function setTab(newTab: string) {
    router.replace(`${pathname}?tab=${newTab}`)
  }
  return (
    <Tabs
      defaultValue={defaultValue}
      value={tab}
      onValueChange={setTab}
      className="flex min-h-0 flex-1 flex-col"
    >
      <TabsList className="w-full shrink-0">
        {tabs.map(({ title, value }) => (
          <TabsTrigger key={value} value={value} className="text-md grow">
            {title}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map(({ value, content }) => (
        <TabsContent
          key={value}
          value={value}
          className="min-h-0 flex-1 overflow-y-auto data-[state=active]:flex data-[state=active]:flex-col"
        >
          {content}
        </TabsContent>
      ))}
    </Tabs>
  )
}
