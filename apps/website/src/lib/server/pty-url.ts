/**
 * Builds the browser WebSocket URL targeting `/ws/terminal?ticket=...`.
 *
 * When `publicBaseUrl` (`COORDINATOR_PUBLIC_URL`) is configured, converts its
 * `http:`/`https:` scheme to `ws:`/`wss:` and preserves any base path.
 * When unset (the default), returns a same-origin relative path
 * (`/ws/terminal?ticket=...`) so browsers connect through the website server's
 * `/ws/terminal` WebSocket proxy without exposing the coordinator publicly.
 */
export function buildCoordinatorPtyWsUrl(
  baseUrl: string | undefined,
  ticket: string,
): string {
  const query = `ticket=${encodeURIComponent(ticket)}`
  if (!baseUrl) {
    return `/ws/terminal?${query}`
  }

  const parsed = new URL(baseUrl)
  parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:"
  const basePath = parsed.pathname.replace(/\/+$/, "")
  parsed.pathname = `${basePath}/ws/terminal`
  parsed.search = query
  return parsed.toString()
}
