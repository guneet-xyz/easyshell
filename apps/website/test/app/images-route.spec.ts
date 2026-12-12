import { encode } from "base64-arraybuffer"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const limitMock = vi.fn()
const whereMock = vi.fn(() => ({ limit: limitMock }))
const fromMock = vi.fn(() => ({ where: whereMock }))
const selectMock = vi.fn(() => ({ from: fromMock }))

vi.mock("@/db", () => ({
  db: {
    select: selectMock,
  },
}))

const { GET } = await import("@/app/images/[name]/route")

describe("GET /images/[name]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 404 when image is not found", async () => {
    limitMock.mockResolvedValueOnce([])
    const res = await GET(new Request("http://localhost/images/missing.png"), {
      params: Promise.resolve({ name: "missing.png" }),
    })
    expect(res.status).toBe(404)
  })

  it("serves accurate content-type, nosniff, and immutable caching for UUID filenames", async () => {
    const raw = new Uint8Array([1, 2, 3, 4]).buffer
    limitMock.mockResolvedValueOnce([{ base64: encode(raw) }])

    const uuidName = "550e8400-e29b-41d4-a716-446655440000.png"
    const res = await GET(new Request(`http://localhost/images/${uuidName}`), {
      params: Promise.resolve({ name: uuidName }),
    })

    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("image/png")
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    )
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
  })

  it("uses shorter cache TTL for legacy numeric filenames", async () => {
    const raw = new Uint8Array([1, 2, 3, 4]).buffer
    limitMock.mockResolvedValueOnce([{ base64: encode(raw) }])

    const res = await GET(new Request("http://localhost/images/1.webp"), {
      params: Promise.resolve({ name: "1.webp" }),
    })

    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("image/webp")
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600")
  })
})
