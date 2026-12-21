import { describe, expect, it } from "vitest"

import {
  DEFAULT_OAUTH_ERROR_MESSAGE,
  DEFAULT_OAUTH_LINK_ERROR_MESSAGE,
  getAuthClientErrorMessage,
  getOAuthErrorMessage,
  OAUTH_ERROR_MESSAGES,
} from "@/lib/oauth-errors"

describe("getOAuthErrorMessage", () => {
  it("returns null for null, undefined, empty, or whitespace-only error codes", () => {
    expect(getOAuthErrorMessage(null)).toBeNull()
    expect(getOAuthErrorMessage(undefined)).toBeNull()
    expect(getOAuthErrorMessage("")).toBeNull()
    expect(getOAuthErrorMessage("   ")).toBeNull()
  })

  it("maps every documented Better Auth and OAuth 2.0 error code to plain-English copy", () => {
    const requiredCodes = [
      "access_denied",
      "account_not_linked",
      "oauth_account_already_linked",
      "account_already_linked_to_different_user",
      "email_not_verified",
      "unable_to_get_user_info",
      "invalid_callback_request",
      "state_mismatch",
      "email_does_not_match",
      "unable_to_link_account",
      "failed_to_unlink_last_account",
      "session_not_fresh",
    ]

    for (const code of requiredCodes) {
      const msg = getOAuthErrorMessage(code)
      expect(msg).toBeTruthy()
      expect(msg).toBe(OAUTH_ERROR_MESSAGES[code])
      expect(msg).not.toContain("_")
    }
  })

  it("normalizes uppercase and padded Better Auth error codes", () => {
    expect(getOAuthErrorMessage("  EMAIL_NOT_VERIFIED ")).toBe(
      OAUTH_ERROR_MESSAGES.email_not_verified,
    )
    expect(getOAuthErrorMessage("FAILED_TO_UNLINK_LAST_ACCOUNT")).toBe(
      OAUTH_ERROR_MESSAGES.failed_to_unlink_last_account,
    )
    expect(getOAuthErrorMessage("SESSION_NOT_FRESH")).toBe(
      OAUTH_ERROR_MESSAGES.session_not_fresh,
    )
  })

  it("uses settings-tailored copy when context is 'settings'", () => {
    expect(getOAuthErrorMessage("access_denied", { context: "settings" })).toBe(
      "Account connection was canceled at the provider.",
    )
    expect(getOAuthErrorMessage("access_denied", { context: "login" })).toBe(
      OAUTH_ERROR_MESSAGES.access_denied,
    )
    expect(
      getOAuthErrorMessage("unknown_custom_code", { context: "settings" }),
    ).toBe(DEFAULT_OAUTH_LINK_ERROR_MESSAGE)
  })

  it("never reflects untrusted unknown error codes, XSS payloads, or Object.prototype keys", () => {
    const untrustedInputs = [
      "totally_unknown_code",
      "<script>alert(1)</script>",
      "Visit https://phishing.example to unlock your account",
      "constructor",
      "toString",
      "__proto__",
      "hasOwnProperty",
    ]

    for (const input of untrustedInputs) {
      const loginMsg = getOAuthErrorMessage(input, { context: "login" })
      expect(loginMsg).toBe(DEFAULT_OAUTH_ERROR_MESSAGE)
      expect(loginMsg).not.toContain(input)

      const settingsMsg = getOAuthErrorMessage(input, { context: "settings" })
      expect(settingsMsg).toBe(DEFAULT_OAUTH_LINK_ERROR_MESSAGE)
      expect(settingsMsg).not.toContain(input)
    }
  })
})

describe("getAuthClientErrorMessage", () => {
  it("maps known Better Auth client error codes and ignores untrusted raw messages", () => {
    expect(
      getAuthClientErrorMessage({
        code: "SESSION_NOT_FRESH",
        message: "Internal stack trace: /app/node_modules/better-auth/...",
      }),
    ).toBe(OAUTH_ERROR_MESSAGES.session_not_fresh)

    expect(
      getAuthClientErrorMessage(
        {
          code: "UNEXPECTED_SERVER_ERROR",
          message: "pg error 42P01 relation does not exist",
        },
        { context: "settings" },
      ),
    ).toBe(DEFAULT_OAUTH_LINK_ERROR_MESSAGE)

    expect(getAuthClientErrorMessage(null)).toBe(DEFAULT_OAUTH_ERROR_MESSAGE)
    expect(getAuthClientErrorMessage(undefined, { context: "settings" })).toBe(
      DEFAULT_OAUTH_LINK_ERROR_MESSAGE,
    )
  })
})
