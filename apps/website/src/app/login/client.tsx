"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { getOAuthErrorMessage } from "@/lib/oauth-errors"

import { LoginForm, type LoginMethods } from "./_components/form"

export function validCallbackUrl(url: string | null): boolean {
  // Linear-time pattern (the previous nested quantifier backtracked exponentially).
  return (
    url == undefined ||
    (url.length <= 256 && /^\/(?:[\w-]+\/)*[\w-]*$/.test(url))
  )
}

export function Client({
  loggedIn,
  methods,
}: {
  loggedIn: boolean
  methods: LoginMethods
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const rawCallback = searchParams.get("callback")
  const errorParam = searchParams.get("error")
  const hasErrorDescription = searchParams.has("error_description")

  const callback = validCallbackUrl(rawCallback) ? rawCallback : "/"

  const [seenErrorParam, setSeenErrorParam] = useState<string | null>(
    errorParam,
  )
  const [oauthError, setOauthError] = useState<string | null>(() =>
    getOAuthErrorMessage(errorParam, { context: "login" }),
  )

  if (errorParam && errorParam !== seenErrorParam) {
    setSeenErrorParam(errorParam)
    setOauthError(getOAuthErrorMessage(errorParam, { context: "login" }))
  }

  useEffect(() => {
    if (loggedIn) {
      toast("You are already logged in")
      if (validCallbackUrl(callback)) {
        router.push(callback ?? "/")
      }
      return
    }

    // Clean up the URL by stripping OAuth error params and invalid/unnecessary params
    const needsCleanUrl =
      errorParam !== null ||
      hasErrorDescription ||
      rawCallback === "/" ||
      (rawCallback !== null && !validCallbackUrl(rawCallback))

    if (needsCleanUrl) {
      if (callback === "/" || callback == null) {
        router.replace("/login")
      } else {
        router.replace(`/login?callback=${callback}`)
      }
    }
  }, [router, loggedIn, callback, rawCallback, errorParam, hasErrorDescription])

  if (loggedIn) return null

  return (
    <LoginForm
      callback={callback ?? "/"}
      methods={methods}
      errorMessage={oauthError}
      onDismissError={() => setOauthError(null)}
    />
  )
}
