import { describe, expect, it } from "vitest"

import { resolveBrowserPtyWsUrl } from "@/lib/pty-ws-url"
import { buildCoordinatorPtyWsUrl } from "@/lib/server/pty-url"

describe("buildCoordinatorPtyWsUrl", () => {
  it("defaults to same-origin relative /ws/terminal when COORDINATOR_PUBLIC_URL is unset", () => {
    expect(buildCoordinatorPtyWsUrl(undefined, "tok.123")).toBe(
      "/ws/terminal?ticket=tok.123",
    )
    expect(buildCoordinatorPtyWsUrl("", "a+b/c=d")).toBe(
      "/ws/terminal?ticket=a%2Bb%2Fc%3Dd",
    )
  })

  it("honors COORDINATOR_PUBLIC_URL override for http and https", () => {
    expect(buildCoordinatorPtyWsUrl("http://localhost:4100", "tok")).toBe(
      "ws://localhost:4100/ws/terminal?ticket=tok",
    )
    expect(
      buildCoordinatorPtyWsUrl("https://pty.easyshell.sh/gateway/", "tok+1"),
    ).toBe("wss://pty.easyshell.sh/gateway/ws/terminal?ticket=tok%2B1")
  })
})

describe("resolveBrowserPtyWsUrl", () => {
  it("resolves relative /ws/terminal against https:// to wss://", () => {
    expect(
      resolveBrowserPtyWsUrl("/ws/terminal?ticket=abc", {
        protocol: "https:",
        host: "easyshell.sh",
      }),
    ).toBe("wss://easyshell.sh/ws/terminal?ticket=abc")
  })

  it("resolves relative /ws/terminal against http:// to ws://", () => {
    expect(
      resolveBrowserPtyWsUrl("/ws/terminal?ticket=abc", {
        protocol: "http:",
        host: "localhost:3000",
      }),
    ).toBe("ws://localhost:3000/ws/terminal?ticket=abc")
  })

  it("passes absolute ws:// and wss:// override URLs through unchanged", () => {
    expect(
      resolveBrowserPtyWsUrl("wss://pty.easyshell.dev/ws/terminal?ticket=abc", {
        protocol: "http:",
        host: "localhost:3000",
      }),
    ).toBe("wss://pty.easyshell.dev/ws/terminal?ticket=abc")

    expect(
      resolveBrowserPtyWsUrl("ws://localhost:4100/ws/terminal?ticket=abc", {
        protocol: "https:",
        host: "easyshell.sh",
      }),
    ).toBe("ws://localhost:4100/ws/terminal?ticket=abc")
  })
})
