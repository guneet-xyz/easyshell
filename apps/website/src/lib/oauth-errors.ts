export type OAuthErrorContext = "login" | "settings"

export const DEFAULT_OAUTH_ERROR_MESSAGE =
  "We couldn't complete sign-in. Please try again."

export const DEFAULT_OAUTH_LINK_ERROR_MESSAGE =
  "We couldn't update your connected account. Please try again."

/**
 * Strict allowlist mapping Better Auth and OAuth 2.0 error codes to concise,
 * plain-English user messages. Unknown codes and raw `error_description` query
 * parameters are never reflected into the UI.
 */
export const OAUTH_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  // Standard OAuth 2.0 user cancellation / refusal
  access_denied:
    "Sign-in was canceled at the provider. You can try again whenever you're ready.",

  // Account linking & ownership conflicts
  account_not_linked:
    "An account with this email already exists. Sign in with your existing method first, then connect this provider in Settings.",
  oauth_account_already_linked:
    "This provider account is already connected to another EasyShell user.",
  account_already_linked_to_different_user:
    "This provider account is already connected to another EasyShell user.",
  social_account_already_linked:
    "This provider account is already connected to another EasyShell user.",
  account_ownership_conflict:
    "This provider account is already connected to another EasyShell user.",
  linked_account_already_exists:
    "This provider account is already connected to your account.",
  email_does_not_match:
    "The email on that provider account doesn't match your EasyShell account email.",
  linking_different_emails_not_allowed:
    "The email on that provider account doesn't match your EasyShell account email.",
  unable_to_link_account:
    "We couldn't connect this provider account. Make sure your email is verified with the provider and try again.",
  linking_not_allowed:
    "We couldn't connect this provider account. Make sure your email is verified with the provider and try again.",
  linking_failed:
    "We couldn't connect this provider account. Please try again.",

  // Email verification & missing profile data
  email_not_verified:
    "Your email address with this provider isn't verified yet. Verify your email there and try again.",
  email_not_found:
    "Your provider didn't share an email address. Check your provider account settings and try again.",
  user_email_not_found:
    "Your provider didn't share an email address. Check your provider account settings and try again.",
  unable_to_get_user_info:
    "We couldn't retrieve your profile from the provider. Please try again.",
  failed_to_get_user_info:
    "We couldn't retrieve your profile from the provider. Please try again.",

  // OAuth callback, code, and CSRF state failures
  invalid_callback_request:
    "The sign-in response from the provider was invalid. Please try signing in again.",
  state_mismatch:
    "Your sign-in session expired or couldn't be verified. Please try again.",
  state_not_found:
    "Your sign-in session expired or couldn't be verified. Please try again.",
  state_expired: "Your sign-in session expired. Please start sign-in again.",
  no_code:
    "The provider didn't return an authorization code. Please try again.",
  invalid_code:
    "The sign-in authorization expired or was already used. Please try again.",
  issuer_missing: "We couldn't verify the provider response. Please try again.",
  issuer_mismatch:
    "We couldn't verify the provider response. Please try again.",
  nonce_binding_missing:
    "We couldn't verify the sign-in token. Please try again.",
  no_callback_url:
    "We couldn't complete the sign-in redirect. Please try again.",
  oauth_provider_not_found: "This sign-in provider isn't currently enabled.",
  provider_not_found: "This sign-in provider isn't currently enabled.",

  // Account unlinking & session freshness
  failed_to_unlink_last_account:
    "You can't disconnect your only sign-in method.",
  account_not_found:
    "That connected account was already removed. Refreshing your settings may help.",
  session_not_fresh:
    "For your security, please sign in again before disconnecting an account.",
  session_expired:
    "Your session has expired. Please sign in again to continue.",

  // General auth failures
  signup_disabled:
    "New account sign-ups with this provider are currently disabled.",
  unable_to_create_user:
    "We couldn't create your account right now. Please try again.",
  internal_server_error:
    "Something went wrong while contacting the sign-in service. Please try again.",
}

const SETTINGS_CONTEXT_OVERRIDES: Readonly<Record<string, string>> = {
  access_denied: "Account connection was canceled at the provider.",
  invalid_callback_request:
    "The response from the provider was invalid. Please try connecting again.",
  state_mismatch:
    "Your account-linking session expired or couldn't be verified. Please try again.",
  state_not_found:
    "Your account-linking session expired or couldn't be verified. Please try again.",
  state_expired:
    "Your account-linking session expired. Please try connecting again.",
}

/**
 * Maps an OAuth or Better Auth error code (from `?error=` or an API error
 * payload) to a safe, plain-English message using a strict allowlist.
 *
 * Returns `null` when `code` is missing or blank.
 */
export function getOAuthErrorMessage(
  code: string | null | undefined,
  options?: { context?: OAuthErrorContext },
): string | null {
  if (typeof code !== "string") return null
  const normalized = code.trim().toLowerCase()
  if (normalized.length === 0) return null

  const context = options?.context ?? "login"
  if (
    context === "settings" &&
    Object.hasOwn(SETTINGS_CONTEXT_OVERRIDES, normalized)
  ) {
    return SETTINGS_CONTEXT_OVERRIDES[normalized]!
  }

  if (Object.hasOwn(OAUTH_ERROR_MESSAGES, normalized)) {
    return OAUTH_ERROR_MESSAGES[normalized]!
  }

  return context === "settings"
    ? DEFAULT_OAUTH_LINK_ERROR_MESSAGE
    : DEFAULT_OAUTH_ERROR_MESSAGE
}

/**
 * Resolves a Better Auth client `{ error }` payload to a safe plain-English
 * message without ever leaking raw codes, stack traces, or unexpected internals.
 */
export function getAuthClientErrorMessage(
  error: { code?: string | null; message?: string | null } | null | undefined,
  options?: { context?: OAuthErrorContext },
): string {
  const mapped = getOAuthErrorMessage(error?.code, options)
  if (mapped) return mapped

  return options?.context === "settings"
    ? DEFAULT_OAUTH_LINK_ERROR_MESSAGE
    : DEFAULT_OAUTH_ERROR_MESSAGE
}
