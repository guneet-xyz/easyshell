/**
 * Converts an HTTP(S) coordinator base URL into a WebSocket URL targeting
 * `/ws/terminal?ticket=...`.
 */
export function buildCoordinatorPtyWsUrl(
  baseUrl: string,
  ticket: string,
): string {
  const parsed = new URL(baseUrl)
  parsed.protocol = parsed.protocol === "https:" ? "wss:" : "ws:"
  const basePath = parsed.pathname.replace(/\/+$/, "")
  parsed.pathname = `${basePath}/ws/terminal`
  parsed.search = `ticket=${encodeURIComponent(ticket)}`
  return parsed.toString()
}
