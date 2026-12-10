import { beforeEach, describe, expect, it, vi } from "vitest"

const mockEnv: { NEXT_PUBLIC_APP_URL?: string } = {
  NEXT_PUBLIC_APP_URL: undefined,
}

vi.mock("@/env", () => ({
  env: mockEnv,
}))

const { default: robots } = await import("@/app/robots")

beforeEach(() => {
  mockEnv.NEXT_PUBLIC_APP_URL = undefined
})

describe("robots()", () => {
  it("allows public pages, disallows private routes, and links the default sitemap", () => {
    const config = robots()

    expect(config.rules).toEqual({
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api", "/settings"],
    })
    expect(config.sitemap).toBe("https://easyshell.sh/sitemap.xml")
  })

  it("uses NEXT_PUBLIC_APP_URL when configured", () => {
    mockEnv.NEXT_PUBLIC_APP_URL = "https://preview.easyshell.sh/"
    const config = robots()

    expect(config.sitemap).toBe("https://preview.easyshell.sh/sitemap.xml")
  })
})
