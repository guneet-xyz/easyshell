"use client"

import { AlertCircle, Loader2, X } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import {
  PiDiscordLogo,
  PiDiscordLogoDuotone,
  PiEnvelope,
  PiEnvelopeDuotone,
  PiGithubLogo,
  PiGithubLogoDuotone,
  PiGoogleLogo,
  PiGoogleLogoDuotone,
} from "react-icons/pi"
import { toast } from "sonner"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { authClient } from "@/lib/auth-client"
import {
  DEFAULT_OAUTH_ERROR_MESSAGE,
  getAuthClientErrorMessage,
} from "@/lib/oauth-errors"
import { cn } from "@/lib/utils"

export type SocialProviderId = "google" | "github" | "discord"

export type LoginMethods = {
  social: SocialProviderId[]
  email: boolean
}

const PROVIDER_META: ReadonlyArray<{
  id: SocialProviderId
  label: string
  Icon: typeof PiGoogleLogo
  DuotoneIcon: typeof PiGoogleLogoDuotone
}> = [
  {
    id: "google",
    label: "Google",
    Icon: PiGoogleLogo,
    DuotoneIcon: PiGoogleLogoDuotone,
  },
  {
    id: "github",
    label: "GitHub",
    Icon: PiGithubLogo,
    DuotoneIcon: PiGithubLogoDuotone,
  },
  {
    id: "discord",
    label: "Discord",
    Icon: PiDiscordLogo,
    DuotoneIcon: PiDiscordLogoDuotone,
  },
]

export function buildLoginErrorCallbackUrl(callback: string): string {
  return callback && callback !== "/"
    ? `/login?callback=${encodeURIComponent(callback)}`
    : "/login"
}

export async function startSocialSignIn({
  provider,
  callbackURL,
  signInSocial,
}: {
  provider: SocialProviderId
  callbackURL: string
  signInSocial: (opts: {
    provider: SocialProviderId
    callbackURL: string
    errorCallbackURL: string
  }) => Promise<{
    error?: { code?: string | null; message?: string | null } | null
  } | void>
}): Promise<{ ok: true } | { ok: false; errorMessage: string }> {
  try {
    const result = await signInSocial({
      provider,
      callbackURL,
      errorCallbackURL: buildLoginErrorCallbackUrl(callbackURL),
    })
    if (result?.error) {
      return {
        ok: false,
        errorMessage: getAuthClientErrorMessage(result.error, {
          context: "login",
        }),
      }
    }
    return { ok: true }
  } catch {
    return {
      ok: false,
      errorMessage: DEFAULT_OAUTH_ERROR_MESSAGE,
    }
  }
}

export function LoginForm({
  callback,
  methods,
  errorMessage = null,
  onDismissError,
  initialPendingProvider = null,
}: {
  callback: string
  methods: LoginMethods
  errorMessage?: string | null
  onDismissError?: () => void
  initialPendingProvider?: SocialProviderId | null
}) {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [sending, setSending] = useState(false)
  const [pendingProvider, setPendingProvider] =
    useState<SocialProviderId | null>(initialPendingProvider)

  const enabledSocialProviders = PROVIDER_META.filter(({ id }) =>
    methods.social.includes(id),
  )
  const isBusy = pendingProvider !== null || sending

  async function handleSocialLogin(provider: SocialProviderId) {
    if (isBusy) return
    onDismissError?.()
    setPendingProvider(provider)
    const outcome = await startSocialSignIn({
      provider,
      callbackURL: callback,
      signInSocial: (opts) => authClient.signIn.social(opts),
    })
    if (!outcome.ok) {
      setPendingProvider(null)
      toast.error(outcome.errorMessage)
    }
  }

  async function handleEmailLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isBusy) return

    const parsedEmail = z.email().safeParse(email.trim())
    if (!parsedEmail.success) {
      toast.error("Please enter a valid email address.")
      return
    }
    onDismissError?.()
    setSending(true)
    const { error } = await authClient.signIn.magicLink({
      email: parsedEmail.data,
      callbackURL: callback,
    })
    setSending(false)
    if (error) {
      toast.error("Could not send the sign-in email. Try again later.")
      return
    }
    router.push("/verify-request")
  }

  return (
    <div className="flex w-full max-w-md flex-col items-center justify-center gap-4 rounded-xl border bg-card p-8 shadow-xl dark:bg-transparent">
      <div>
        <h1 className="text-center text-2xl font-semibold">easyshell.sh</h1>
        <h2 className="text-center font-semibold text-neutral-600 dark:text-neutral-400">
          Login
        </h2>
      </div>

      {errorMessage && (
        <div
          role="alert"
          data-testid="oauth-error-alert"
          className="flex w-full items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm text-red-700 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="flex-1 leading-snug">{errorMessage}</p>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss sign-in error"
              className="rounded p-0.5 text-red-700/80 transition-colors hover:bg-red-500/15 hover:text-red-900 dark:text-red-300/80 dark:hover:text-red-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {enabledSocialProviders.length > 0 && (
        <div className="w-full py-2">
          <Card className="flex w-full flex-col gap-3 p-4">
            {enabledSocialProviders.map(({ id, label, Icon, DuotoneIcon }) => {
              const isPending = pendingProvider === id
              return (
                <Button
                  key={id}
                  type="button"
                  data-testid={`login-provider-${id}`}
                  className="group flex w-full items-center gap-2 hover:bg-neutral-200 dark:hover:bg-neutral-200 dark:hover:text-black"
                  variant="secondary"
                  disabled={isBusy}
                  aria-busy={isPending || undefined}
                  onClick={() => void handleSocialLogin(id)}
                >
                  <div className="relative flex h-6 w-6 shrink-0 items-center justify-center">
                    {isPending ? (
                      <Loader2
                        className="h-5 w-5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <>
                        <Icon
                          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-2xl transition-opacity group-hover:opacity-0"
                          aria-hidden="true"
                        />
                        <DuotoneIcon
                          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-2xl opacity-0 transition-opacity group-hover:opacity-100"
                          aria-hidden="true"
                        />
                      </>
                    )}
                  </div>
                  <span className="grow text-center">
                    {isPending
                      ? `Redirecting to ${label}...`
                      : `Login with ${label}`}
                  </span>
                </Button>
              )
            })}
          </Card>
        </div>
      )}

      {enabledSocialProviders.length > 0 && methods.email && (
        <Separator>
          <p className="bg-card p-2 text-xs font-semibold text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
            OR
          </p>
        </Separator>
      )}

      {methods.email && (
        <div className="w-full py-2">
          <Card className="w-full px-6 py-4">
            <form
              onSubmit={(event) => void handleEmailLogin(event)}
              className="flex w-full flex-col gap-4"
            >
              <div className="flex flex-col gap-2">
                <label htmlFor="login-email" className="text-sm font-semibold">
                  Email
                </label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="Enter your email address"
                  className="w-full"
                  disabled={isBusy}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                  }}
                />
              </div>
              <Button
                type="submit"
                className="group flex w-full items-center gap-2 hover:bg-neutral-200 dark:hover:bg-neutral-200 dark:hover:text-black"
                variant="secondary"
                disabled={isBusy}
                aria-busy={sending || undefined}
              >
                <div className="relative flex h-6 w-6 shrink-0 items-center justify-center">
                  {sending ? (
                    <Loader2
                      className="h-5 w-5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <>
                      <PiEnvelope
                        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-2xl transition-opacity group-hover:opacity-0"
                        aria-hidden="true"
                      />
                      <PiEnvelopeDuotone
                        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-2xl opacity-0 transition-opacity group-hover:opacity-100"
                        aria-hidden="true"
                      />
                    </>
                  )}
                </div>
                <span className="grow text-center">
                  {sending ? "Sending sign-in link..." : "Login with Email"}
                </span>
              </Button>
            </form>
          </Card>
        </div>
      )}

      <div
        className={cn("text-sm text-neutral-600 dark:text-neutral-400", {
          hidden: callback === "/",
        })}
      >
        <span>You will be redirected to </span>
        <span className="rounded-md border bg-neutral-200 px-2 text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
          {callback}
        </span>
        <span> after logging in.</span>
      </div>
    </div>
  )
}
