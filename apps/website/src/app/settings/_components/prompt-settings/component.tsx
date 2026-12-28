"use client"

import { createContext, useContext, useEffect, useId, useState } from "react"

import { Switch } from "@/components/ui/switch"
import type { SetState } from "@/lib/client"

export function PromptSettings() {
  const { multiline, setMultiline } = usePromptSettingsContext()
  const labelId = useId()
  return (
    <div className="flex items-center justify-between">
      <div>
        <p
          id={labelId}
          className="text-sm font-medium text-gray-700 dark:text-gray-300"
        >
          Multi-Line Submission Prompt
        </p>
        <p className="text-sm text-gray-500">
          Give yourself more space to write your submission commands.
        </p>
      </div>
      <Switch
        checked={multiline}
        onCheckedChange={setMultiline}
        aria-labelledby={labelId}
      />
    </div>
  )
}

const promptSettingsContext = createContext<{
  multiline: boolean
  setMultiline: SetState<boolean>
} | null>(null)

export const usePromptSettingsContext = () => {
  const context = useContext(promptSettingsContext)
  if (!context) {
    throw new Error(
      "usePromptSettingsContext must be used within a PromptSettingsProvider",
    )
  }
  return context
}

export function PromptSettingsContextProvider({
  children,
}: {
  children: React.ReactNode
}) {
  // Without storage the setting isn't remembered, but the prompt still works.
  const [multiline, setMultiline] = useState(() => {
    try {
      return localStorage.getItem("multiline") === "true"
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem("multiline", multiline.toString())
    } catch {}
  }, [multiline])

  return (
    <promptSettingsContext.Provider value={{ multiline, setMultiline }}>
      {children}
    </promptSettingsContext.Provider>
  )
}
