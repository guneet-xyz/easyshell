import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUTs ───────────────────────

const {
  searchParamsState,
  routerMock,
  signInSocialMock,
  signInMagicLinkMock,
  linkSocialMock,
  unlinkAccountMock,
  toastMock,
} = vi.hoisted(() => ({
  searchParamsState: {
    current: new URLSearchParams(),
  },
  routerMock: {
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  },
  signInSocialMock: vi.fn(),
  signInMagicLinkMock: vi.fn(),
  linkSocialMock: vi.fn(),
  unlinkAccountMock: vi.fn(),
  toastMock: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
  }),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  useSearchParams: () => searchParamsState.current,
}))

vi.mock("sonner", () => ({
  toast: toastMock,
}))

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      social: signInSocialMock,
      magicLink: signInMagicLinkMock,
    },
    linkSocial: linkSocialMock,
    unlinkAccount: unlinkAccountMock,
  },
}))

// ── Import SUTs AFTER mocks are registered ───────────────────────────────────

const { Client, validCallbackUrl } = await import("@/app/login/client")
const { buildLoginErrorCallbackUrl, LoginForm, startSocialSignIn } =
  await import("@/app/login/_components/form")
const {
  canDisconnectProvider,
  connectSocialProvider,
  disconnectSocialProvider,
  ProviderCard,
  ProviderIntegrations,
  SettingsOAuthErrorBanner,
} = await import("@/app/settings/_components/provider-cards")
const {
  DEFAULT_OAUTH_ERROR_MESSAGE,
  DEFAULT_OAUTH_LINK_ERROR_MESSAGE,
  OAUTH_ERROR_MESSAGES,
} = await import("@/lib/oauth-errors")

function extractButtons(html: string): string[] {
  return html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
}

beforeEach(() => {
  vi.clearAllMocks()
  searchParamsState.current = new URLSearchParams()
})

describe("/login LoginForm & Client OAuth UX", () => {
  it("renders only the configured subset of Google, GitHub, Discord, and Email methods", () => {
    const allThreeHtml = renderToStaticMarkup(
      React.createElement(LoginForm, {
        callback: "/",
        methods: { social: ["google", "github", "discord"], email: true },
      }),
    )
    expect(allThreeHtml).toContain("Login with Google")
    expect(allThreeHtml).toContain("Login with GitHub")
    expect(allThreeHtml).toContain("Login with Discord")
    expect(allThreeHtml).toContain(">OR<")
    expect(allThreeHtml).toContain("Login with Email")

    const subsetHtml = renderToStaticMarkup(
      React.createElement(LoginForm, {
        callback: "/",
        methods: { social: ["github", "discord"], email: false },
      }),
    )
    expect(subsetHtml).not.toContain("Login with Google")
    expect(subsetHtml).toContain("Login with GitHub")
    expect(subsetHtml).toContain("Login with Discord")
    expect(subsetHtml).not.toContain(">OR<")
    expect(subsetHtml).not.toContain("Login with Email")
  })

  it("disables all buttons and shows a spinner on the pending social provider", () => {
    const html = renderToStaticMarkup(
      React.createElement(LoginForm, {
        callback: "/settings",
        methods: { social: ["google", "github", "discord"], email: true },
        initialPendingProvider: "google",
      }),
    )

    expect(html).toContain("Redirecting to Google...")
    expect(html).toContain("animate-spin")
    expect(html).toContain('aria-busy="true"')

    const buttons = extractButtons(html)
    // 3 social + 1 email submit button
    expect(buttons).toHaveLength(4)
    for (const button of buttons) {
      expect(button).toContain("disabled=")
    }
  })

  it("renders mapped inline alert for ?error= without reflecting untrusted error_description", () => {
    searchParamsState.current = new URLSearchParams(
      "error=access_denied&error_description=<script>alert(1)</script>",
    )

    const html = renderToStaticMarkup(
      React.createElement(Client, {
        loggedIn: false,
        methods: { social: ["google", "github"], email: false },
      }),
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain('data-testid="oauth-error-alert"')
    expect(html).toContain("Sign-in was canceled at the provider")
    expect(html).not.toContain("access_denied")
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("alert(1)")
  })

  it("validates callback URLs safely and builds errorCallbackURL preserving safe callbacks", () => {
    expect(validCallbackUrl("/settings")).toBe(true)
    expect(validCallbackUrl("/problems/say-hello")).toBe(true)
    expect(validCallbackUrl("https://evil.example")).toBe(false)
    expect(validCallbackUrl("//evil.example")).toBe(false)

    expect(buildLoginErrorCallbackUrl("/")).toBe("/login")
    expect(buildLoginErrorCallbackUrl("/settings")).toBe(
      "/login?callback=%2Fsettings",
    )
  })

  it("handles { error } and thrown rejections from authClient.signIn.social cleanly", async () => {
    signInSocialMock.mockResolvedValueOnce({
      error: { code: "OAUTH_PROVIDER_NOT_FOUND", message: "raw details" },
    })

    const errorOutcome = await startSocialSignIn({
      provider: "discord",
      callbackURL: "/browse",
      signInSocial: signInSocialMock,
    })

    expect(signInSocialMock).toHaveBeenCalledWith({
      provider: "discord",
      callbackURL: "/browse",
      errorCallbackURL: "/login?callback=%2Fbrowse",
    })
    expect(errorOutcome).toEqual({
      ok: false,
      errorMessage: OAUTH_ERROR_MESSAGES.oauth_provider_not_found,
    })

    signInSocialMock.mockRejectedValueOnce(new Error("network down"))
    const throwOutcome = await startSocialSignIn({
      provider: "github",
      callbackURL: "/",
      signInSocial: signInSocialMock,
    })
    expect(throwOutcome).toEqual({
      ok: false,
      errorMessage: DEFAULT_OAUTH_ERROR_MESSAGE,
    })
  })
})

describe("/settings ProviderCard, ProviderIntegrations & lockout protection", () => {
  it("renders accessible semantic <button> controls for Connect and Disconnect", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProviderIntegrations, {
        enabledProviders: ["google", "github", "discord"],
        providers: {
          google: true,
          github: true,
          discord: false,
          accountIds: {
            google: "acc-g",
            github: "acc-gh",
          },
        },
        canUseEmailSignIn: false,
      }),
    )

    const buttons = extractButtons(html)
    expect(buttons).toHaveLength(3)
    expect(buttons[0]).toContain('type="button"')
    expect(buttons[0]).toContain("Disconnect Google")
    expect(buttons[0]).not.toContain("disabled=")

    expect(buttons[1]).toContain('type="button"')
    expect(buttons[1]).toContain("Disconnect GitHub")
    expect(buttons[1]).not.toContain("disabled=")

    expect(buttons[2]).toContain('type="button"')
    expect(buttons[2]).toContain("Connect Discord")
    expect(buttons[2]).not.toContain("disabled=")

    expect(html).not.toContain("Required for sign-in")
  })

  it("enforces lockout protection when a user has only one linked provider and no email sign-in fallback", () => {
    expect(
      canDisconnectProvider({
        linkedProviderCount: 1,
        canUseEmailSignIn: false,
      }),
    ).toBe(false)
    expect(
      canDisconnectProvider({
        linkedProviderCount: 1,
        canUseEmailSignIn: true,
      }),
    ).toBe(true)
    expect(
      canDisconnectProvider({
        linkedProviderCount: 2,
        canUseEmailSignIn: false,
      }),
    ).toBe(true)

    const lockedHtml = renderToStaticMarkup(
      React.createElement(ProviderIntegrations, {
        enabledProviders: ["google", "github", "discord"],
        providers: {
          google: false,
          github: true,
          discord: false,
          accountIds: { github: "acc-gh" },
        },
        canUseEmailSignIn: false,
      }),
    )

    const buttons = extractButtons(lockedHtml)
    expect(buttons).toHaveLength(3)
    // Google (Connect) enabled, GitHub (Disconnect) disabled, Discord (Connect) enabled
    expect(buttons[0]).toContain("Connect Google")
    expect(buttons[0]).not.toContain("disabled=")
    expect(buttons[1]).toContain("Disconnect GitHub")
    expect(buttons[1]).toContain("disabled=")
    expect(buttons[1]).toContain('aria-describedby="provider-lockout-github"')
    expect(lockedHtml).toContain("Required for sign-in")
    expect(buttons[2]).toContain("Connect Discord")
    expect(buttons[2]).not.toContain("disabled=")

    // With verified email magic-link fallback, the sole linked OAuth provider CAN be disconnected
    const withEmailHtml = renderToStaticMarkup(
      React.createElement(ProviderIntegrations, {
        enabledProviders: ["github"],
        providers: {
          google: false,
          github: true,
          discord: false,
          accountIds: { github: "acc-gh" },
        },
        canUseEmailSignIn: true,
      }),
    )
    const emailButtons = extractButtons(withEmailHtml)
    expect(emailButtons[0]).toContain("Disconnect GitHub")
    expect(emailButtons[0]).not.toContain("disabled=")
    expect(withEmailHtml).not.toContain("Required for sign-in")
  })

  it("renders loading spinners and disabled buttons while connecting or disconnecting", () => {
    const connectingHtml = renderToStaticMarkup(
      React.createElement(ProviderCard, {
        provider: "google",
        connected: false,
        initialPendingAction: "connect",
      }),
    )
    expect(connectingHtml).toContain("Connecting...")
    expect(connectingHtml).toContain("animate-spin")
    expect(connectingHtml).toContain("disabled=")
    expect(connectingHtml).toContain('aria-busy="true"')

    const disconnectingHtml = renderToStaticMarkup(
      React.createElement(ProviderCard, {
        provider: "discord",
        connected: true,
        accountId: "acc-discord",
        canDisconnect: true,
        initialPendingAction: "disconnect",
      }),
    )
    expect(disconnectingHtml).toContain("Disconnecting...")
    expect(disconnectingHtml).toContain("animate-spin")
    expect(disconnectingHtml).toContain("disabled=")
    expect(disconnectingHtml).toContain('aria-busy="true"')
  })

  it("calls linkSocial with /settings callbackURL & errorCallbackURL and unlinkAccount with Better Auth accountId", async () => {
    linkSocialMock.mockResolvedValueOnce({})
    expect(
      await connectSocialProvider({
        provider: "google",
        linkSocial: linkSocialMock,
      }),
    ).toEqual({ ok: true })
    expect(linkSocialMock).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/settings",
      errorCallbackURL: "/settings",
    })

    linkSocialMock.mockResolvedValueOnce({
      error: { code: "SOCIAL_ACCOUNT_ALREADY_LINKED" },
    })
    expect(
      await connectSocialProvider({
        provider: "github",
        linkSocial: linkSocialMock,
      }),
    ).toEqual({
      ok: false,
      errorMessage: OAUTH_ERROR_MESSAGES.social_account_already_linked,
    })

    unlinkAccountMock.mockResolvedValueOnce({ data: { status: true } })
    expect(
      await disconnectSocialProvider({
        accountId: "acc-discord-99",
        unlinkAccount: unlinkAccountMock,
      }),
    ).toEqual({ ok: true })
    expect(unlinkAccountMock).toHaveBeenCalledWith({
      accountId: "acc-discord-99",
    })

    unlinkAccountMock.mockResolvedValueOnce({
      error: { code: "SESSION_NOT_FRESH" },
    })
    expect(
      await disconnectSocialProvider({
        accountId: "acc-discord-99",
        unlinkAccount: unlinkAccountMock,
      }),
    ).toEqual({
      ok: false,
      errorMessage: OAUTH_ERROR_MESSAGES.session_not_fresh,
    })

    unlinkAccountMock.mockRejectedValueOnce(new Error("boom"))
    expect(
      await disconnectSocialProvider({
        accountId: "acc-discord-99",
        unlinkAccount: unlinkAccountMock,
      }),
    ).toEqual({
      ok: false,
      errorMessage: DEFAULT_OAUTH_LINK_ERROR_MESSAGE,
    })
  })

  it("renders mapped inline error banner on /settings for ?error= redirect failures", () => {
    searchParamsState.current = new URLSearchParams(
      "error=account_already_linked_to_different_user&error_description=evil",
    )

    const html = renderToStaticMarkup(
      React.createElement(SettingsOAuthErrorBanner),
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain('data-testid="settings-oauth-error-alert"')
    expect(html).toContain(
      "This provider account is already connected to another EasyShell user.",
    )
    expect(html).not.toContain("account_already_linked_to_different_user")
    expect(html).not.toContain("evil")
  })
})
