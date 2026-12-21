"use client"

import { AlertCircle, Loader2, X } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"
import {
  PiDiscordLogo,
  PiDiscordLogoDuotone,
  PiGithubLogo,
  PiGithubLogoDuotone,
  PiGoogleLogo,
  PiGoogleLogoDuotone,
} from "react-icons/pi"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"
import {
  DEFAULT_OAUTH_LINK_ERROR_MESSAGE,
  getAuthClientErrorMessage,
  getOAuthErrorMessage,
} from "@/lib/oauth-errors"
import { cn } from "@/lib/utils"

export type ProviderType = "google" | "github" | "discord"

const PROVIDER_ORDER: ReadonlyArray<ProviderType> = [
  "google",
  "github",
  "discord",
]

const PROVIDER_NAMES: Readonly<Record<ProviderType, string>> = {
  discord: "Discord",
  github: "GitHub",
  google: "Google",
}

const PROVIDER_ICONS: Readonly<
  Record<ProviderType, { connected: ReactNode; disconnected: ReactNode }>
> = {
  discord: {
    connected: (
      <PiDiscordLogoDuotone className="h-6 w-6 shrink-0" aria-hidden="true" />
    ),
    disconnected: (
      <PiDiscordLogo className="h-6 w-6 shrink-0" aria-hidden="true" />
    ),
  },
  github: {
    connected: (
      <PiGithubLogoDuotone className="h-6 w-6 shrink-0" aria-hidden="true" />
    ),
    disconnected: (
      <PiGithubLogo className="h-6 w-6 shrink-0" aria-hidden="true" />
    ),
  },
  google: {
    connected: (
      <PiGoogleLogoDuotone className="h-6 w-6 shrink-0" aria-hidden="true" />
    ),
    disconnected: (
      <PiGoogleLogo className="h-6 w-6 shrink-0" aria-hidden="true" />
    ),
  },
}

/**
 * Returns `true` only when disconnecting a linked OAuth provider will leave
 * the user with at least one other usable sign-in method (another enabled
 * OAuth provider, or verified email magic-link sign-in).
 */
export function canDisconnectProvider({
  linkedProviderCount,
  canUseEmailSignIn,
}: {
  linkedProviderCount: number
  canUseEmailSignIn: boolean
}): boolean {
  return canUseEmailSignIn || linkedProviderCount > 1
}

export async function connectSocialProvider({
  provider,
  linkSocial,
}: {
  provider: ProviderType
  linkSocial: (opts: {
    provider: ProviderType
    callbackURL: string
    errorCallbackURL: string
  }) => Promise<{
    error?: { code?: string | null; message?: string | null } | null
  } | void>
}): Promise<{ ok: true } | { ok: false; errorMessage: string }> {
  try {
    const result = await linkSocial({
      provider,
      callbackURL: "/settings",
      errorCallbackURL: "/settings",
    })
    if (result?.error) {
      return {
        ok: false,
        errorMessage: getAuthClientErrorMessage(result.error, {
          context: "settings",
        }),
      }
    }
    return { ok: true }
  } catch {
    return {
      ok: false,
      errorMessage: DEFAULT_OAUTH_LINK_ERROR_MESSAGE,
    }
  }
}

export async function disconnectSocialProvider({
  accountId,
  unlinkAccount,
}: {
  accountId: string
  unlinkAccount: (opts: { accountId: string }) => Promise<{
    error?: { code?: string | null; message?: string | null } | null
  } | void>
}): Promise<{ ok: true } | { ok: false; errorMessage: string }> {
  try {
    const result = await unlinkAccount({ accountId })
    if (result?.error) {
      return {
        ok: false,
        errorMessage: getAuthClientErrorMessage(result.error, {
          context: "settings",
        }),
      }
    }
    return { ok: true }
  } catch {
    return {
      ok: false,
      errorMessage: DEFAULT_OAUTH_LINK_ERROR_MESSAGE,
    }
  }
}

export function SettingsOAuthErrorBanner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const errorParam = searchParams.get("error")
  const hasErrorDescription = searchParams.has("error_description")

  const [seenErrorParam, setSeenErrorParam] = useState<string | null>(
    errorParam,
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    getOAuthErrorMessage(errorParam, { context: "settings" }),
  )

  if (errorParam && errorParam !== seenErrorParam) {
    setSeenErrorParam(errorParam)
    setErrorMessage(getOAuthErrorMessage(errorParam, { context: "settings" }))
  }

  useEffect(() => {
    if (errorParam !== null || hasErrorDescription) {
      const nextParams = new URLSearchParams(searchParams.toString())
      nextParams.delete("error")
      nextParams.delete("error_description")
      const nextQuery = nextParams.toString()
      router.replace(nextQuery ? `/settings?${nextQuery}` : "/settings")
    }
  }, [router, searchParams, errorParam, hasErrorDescription])

  if (!errorMessage) return null

  return (
    <div
      role="alert"
      data-testid="settings-oauth-error-alert"
      className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm text-red-700 dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-300"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="flex-1 leading-snug">{errorMessage}</p>
      <button
        type="button"
        onClick={() => setErrorMessage(null)}
        aria-label="Dismiss account linking error"
        className="rounded p-0.5 text-red-700/80 transition-colors hover:bg-red-500/15 hover:text-red-900 dark:text-red-300/80 dark:hover:text-red-100"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
}

export interface ProviderCardProps {
  provider: ProviderType
  connected: boolean
  accountId?: string
  canDisconnect?: boolean
  disabled?: boolean
  onPendingChange?: (pending: boolean) => void
  initialPendingAction?: "connect" | "disconnect" | null
}

export function ProviderCard({
  provider,
  connected,
  accountId,
  canDisconnect = true,
  disabled = false,
  onPendingChange,
  initialPendingAction = null,
}: ProviderCardProps) {
  const router = useRouter()
  const [pendingAction, setPendingAction] = useState<
    "connect" | "disconnect" | null
  >(initialPendingAction)

  const providerName = PROVIDER_NAMES[provider]
  const isBusy = disabled || pendingAction !== null
  const disconnectAllowed = canDisconnect && Boolean(accountId)
  const lockoutHintId = `provider-lockout-${provider}`

  async function handleConnect() {
    if (isBusy) return
    setPendingAction("connect")
    onPendingChange?.(true)
    const outcome = await connectSocialProvider({
      provider,
      linkSocial: (opts) => authClient.linkSocial(opts),
    })
    if (!outcome.ok) {
      setPendingAction(null)
      onPendingChange?.(false)
      toast.error(outcome.errorMessage)
    }
  }

  async function handleDisconnect() {
    if (isBusy || !disconnectAllowed || !accountId) return
    setPendingAction("disconnect")
    onPendingChange?.(true)
    const outcome = await disconnectSocialProvider({
      accountId,
      unlinkAccount: (opts) => authClient.unlinkAccount(opts),
    })
    setPendingAction(null)
    onPendingChange?.(false)
    if (!outcome.ok) {
      toast.error(outcome.errorMessage)
      return
    }
    toast.success(`${providerName} disconnected`)
    router.refresh()
  }

  return (
    <div
      data-testid={`provider-card-${provider}`}
      className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-4 shadow-xs dark:bg-neutral-900"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-neutral-50 dark:bg-neutral-800">
          {connected
            ? PROVIDER_ICONS[provider].connected
            : PROVIDER_ICONS[provider].disconnected}
        </div>
        <div className="min-w-0">
          <p className="font-semibold">{providerName}</p>
          <p
            className={cn("text-xs text-neutral-600 dark:text-neutral-400", {
              "text-emerald-700 dark:text-emerald-400": connected,
            })}
          >
            {connected ? "Connected" : "Not connected"}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {connected ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              disabled={isBusy || !disconnectAllowed}
              aria-busy={pendingAction === "disconnect" || undefined}
              aria-describedby={!canDisconnect ? lockoutHintId : undefined}
              onClick={() => void handleDisconnect()}
            >
              {pendingAction === "disconnect" ? (
                <>
                  <Loader2
                    className="mr-1.5 h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Disconnecting...
                </>
              ) : (
                `Disconnect ${providerName}`
              )}
            </Button>
            {!canDisconnect && (
              <p
                id={lockoutHintId}
                className="text-center text-xs text-neutral-500 dark:text-neutral-400"
              >
                Required for sign-in
              </p>
            )}
          </>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full"
            disabled={isBusy}
            aria-busy={pendingAction === "connect" || undefined}
            onClick={() => void handleConnect()}
          >
            {pendingAction === "connect" ? (
              <>
                <Loader2
                  className="mr-1.5 h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
                Connecting...
              </>
            ) : (
              `Connect ${providerName}`
            )}
          </Button>
        )}
      </div>
    </div>
  )
}

export function ProviderIntegrations({
  enabledProviders,
  providers,
  canUseEmailSignIn,
}: {
  enabledProviders: ReadonlyArray<ProviderType>
  providers: {
    google: boolean
    github: boolean
    discord: boolean
    accountIds: Partial<Record<ProviderType, string>>
  }
  canUseEmailSignIn: boolean
}) {
  const [anyPending, setAnyPending] = useState(false)

  const orderedEnabled = PROVIDER_ORDER.filter((provider) =>
    enabledProviders.includes(provider),
  )
  const linkedProviderCount = orderedEnabled.filter(
    (provider) => providers[provider],
  ).length
  const disconnectAllowed = canDisconnectProvider({
    linkedProviderCount,
    canUseEmailSignIn,
  })

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {orderedEnabled.map((provider) => (
        <ProviderCard
          key={provider}
          provider={provider}
          connected={providers[provider]}
          accountId={providers.accountIds[provider]}
          canDisconnect={disconnectAllowed}
          disabled={anyPending}
          onPendingChange={setAnyPending}
        />
      ))}
    </div>
  )
}

export function DiscordCard(props: Omit<ProviderCardProps, "provider">) {
  return <ProviderCard provider="discord" {...props} />
}

export function GithubCard(props: Omit<ProviderCardProps, "provider">) {
  return <ProviderCard provider="github" {...props} />
}

export function GoogleCard(props: Omit<ProviderCardProps, "provider">) {
  return <ProviderCard provider="google" {...props} />
}
