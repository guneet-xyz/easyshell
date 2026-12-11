/**
 * Resolves a PTY WebSocket URL returned by the server for use with the browser
 * `WebSocket` constructor.
 *
 * Relative paths (such as `/ws/terminal?ticket=...`, the default when
 * `COORDINATOR_PUBLIC_URL` is unset) are resolved against the current page
 * origin, upgrading `https:` → `wss:` and `http:` → `ws:`.
 * Absolute `ws://` / `wss://` URLs are returned as-is.
 */
export function resolveBrowserPtyWsUrl(
  wsUrl: string,
  location: Pick<Location, "protocol" | "host">,
): string {
  if (wsUrl.startsWith("ws://") || wsUrl.startsWith("wss://")) {
    return wsUrl
  }

  if (wsUrl.startsWith("/")) {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:"
    return `${protocol}//${location.host}${wsUrl}`
  }

  const parsed = new URL(wsUrl)
  parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:"
  return parsed.toString()
}
