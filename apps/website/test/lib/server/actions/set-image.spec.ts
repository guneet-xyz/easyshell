import { beforeEach, describe, expect, it, vi } from "vitest"

// ─── Mocks must be registered before importing the SUT ──────────────────────

const authMock = vi.fn()
const insertValuesMock = vi.fn()
const insertMock = vi.fn(() => ({ values: insertValuesMock }))
const updateWhereMock = vi.fn()
const updateSetMock = vi.fn(() => ({ where: updateWhereMock }))
const updateMock = vi.fn(() => ({ set: updateSetMock }))
const deleteWhereMock = vi.fn()
const deleteMock = vi.fn(() => ({ where: deleteWhereMock }))
const transactionMock = vi.fn(async (cb: (tx: unknown) => Promise<void>) => {
  await cb({
    insert: insertMock,
    update: updateMock,
    delete: deleteMock,
  })
})

vi.mock("@/lib/server/auth", () => ({
  auth: authMock,
}))

vi.mock("@/db", () => ({
  db: {
    transaction: transactionMock,
  },
}))

const { setUserImage, removeUserImage } =
  await import("@/lib/server/actions/set-image")

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
])
const JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0,
])

const UUID_PNG_RE =
  /^\/images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/

describe("setUserImage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    insertValuesMock.mockResolvedValue(undefined)
    updateWhereMock.mockResolvedValue(undefined)
    deleteWhereMock.mockResolvedValue(undefined)
    transactionMock.mockImplementation(
      async (cb: (tx: unknown) => Promise<void>) => {
        await cb({
          insert: insertMock,
          update: updateMock,
          delete: deleteMock,
        })
      },
    )
  })

  it("rejects unauthenticated and anonymous users", async () => {
    authMock.mockResolvedValue(null)
    const file = new File([PNG_BYTES], "avatar.png", { type: "image/png" })
    expect(await setUserImage(file)).toEqual({
      success: false,
      message: "Not authenticated.",
    })

    authMock.mockResolvedValue({
      user: { id: "guest-1", isAnonymous: true },
    })
    expect(await setUserImage(file)).toEqual({
      success: false,
      message: "Not authenticated.",
    })
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it("rejects oversized, unsupported, and spoofed files", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", isAnonymous: false },
    })

    const tooBig = new File([new Uint8Array(1024 * 1024 + 1)], "big.png", {
      type: "image/png",
    })
    const bigRes = await setUserImage(tooBig)
    expect(bigRes.success).toBe(false)
    expect(bigRes.message).toMatch(/1 MB/i)

    const svg = new File(["<svg></svg>"], "icon.svg", {
      type: "image/svg+xml",
    })
    const svgRes = await setUserImage(svg)
    expect(svgRes.success).toBe(false)
    expect(svgRes.message).toMatch(/Unsupported format/i)

    // Claims image/png but payload is HTML
    const spoofed = new File(["<html>not-a-png</html>"], "evil.png", {
      type: "image/png",
    })
    const spoofRes = await setUserImage(spoofed)
    expect(spoofRes.success).toBe(false)
    expect(spoofRes.message).toMatch(/Invalid or corrupted image/i)
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it("stores uploads under collision-free UUID names derived from verified bytes", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", isAnonymous: false },
    })

    // Deliberately use a deceptive filename extension; server must use verified PNG bytes.
    const file1 = new File([PNG_BYTES], "avatar.exe", { type: "image/png" })
    const file2 = new File([PNG_BYTES], "avatar.exe", { type: "image/png" })

    const res1 = await setUserImage(file1)
    const res2 = await setUserImage(file2)

    expect(res1.success).toBe(true)
    expect(res2.success).toBe(true)
    expect(res1.imageUrl).toMatch(UUID_PNG_RE)
    expect(res2.imageUrl).toMatch(UUID_PNG_RE)
    expect(res1.imageUrl).not.toBe(res2.imageUrl)

    expect(insertValuesMock).toHaveBeenCalledTimes(2)
    expect(updateSetMock).toHaveBeenCalledWith({ image: res1.imageUrl })
    expect(updateSetMock).toHaveBeenCalledWith({ image: res2.imageUrl })
  })

  it("rejects files whose actual arrayBuffer byteLength is empty or exceeds 1 MB", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", isAnonymous: false },
    })

    const fakeOversized = {
      size: 100,
      type: "image/png",
      name: "spoofed-size.png",
      arrayBuffer: async () => new Uint8Array(1024 * 1024 + 1).buffer,
    } as unknown as File
    const oversizedRes = await setUserImage(fakeOversized)
    expect(oversizedRes.success).toBe(false)
    expect(oversizedRes.message).toMatch(/1 MB/i)

    const fakeEmpty = {
      size: 100,
      type: "image/png",
      name: "spoofed-empty.png",
      arrayBuffer: async () => new Uint8Array(0).buffer,
    } as unknown as File
    const emptyRes = await setUserImage(fakeEmpty)
    expect(emptyRes.success).toBe(false)
    expect(emptyRes.message).toMatch(/empty/i)
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it("deletes previous owned /images/ row in the same transaction on replacement, but ignores external OAuth URLs", async () => {
    authMock.mockResolvedValueOnce({
      user: {
        id: "user-1",
        isAnonymous: false,
        image: "/images/550e8400-e29b-41d4-a716-446655440000.png",
      },
    })

    const file1 = new File([PNG_BYTES], "next.png", { type: "image/png" })
    const res1 = await setUserImage(file1)
    expect(res1.success).toBe(true)
    expect(deleteMock).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    authMock.mockResolvedValueOnce({
      user: {
        id: "user-1",
        isAnonymous: false,
        image: "https://avatars.githubusercontent.com/u/12345",
      },
    })

    const file2 = new File([PNG_BYTES], "next2.png", { type: "image/png" })
    const res2 = await setUserImage(file2)
    expect(res2.success).toBe(true)
    expect(deleteMock).not.toHaveBeenCalled()
  })

  it("returns a clean error when the database transaction fails", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", isAnonymous: false },
    })
    transactionMock.mockRejectedValueOnce(new Error("db down"))

    const file = new File([JPEG_BYTES], "photo.jpg", { type: "image/jpeg" })
    const res = await setUserImage(file)
    expect(res).toEqual({
      success: false,
      message: "An unknown error occurred.",
    })
  })
})

describe("removeUserImage", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    updateWhereMock.mockResolvedValue(undefined)
    deleteWhereMock.mockResolvedValue(undefined)
    transactionMock.mockImplementation(
      async (cb: (tx: unknown) => Promise<void>) => {
        await cb({
          insert: insertMock,
          update: updateMock,
          delete: deleteMock,
        })
      },
    )
  })

  it("rejects unauthenticated and anonymous users", async () => {
    authMock.mockResolvedValue(null)
    expect(await removeUserImage()).toEqual({
      success: false,
      message: "Not authenticated.",
    })
    expect(transactionMock).not.toHaveBeenCalled()
  })

  it("clears user.image and deletes previous uploaded /images/ row", async () => {
    authMock.mockResolvedValue({
      user: {
        id: "user-1",
        isAnonymous: false,
        image: "/images/550e8400-e29b-41d4-a716-446655440000.png",
      },
    })

    const res = await removeUserImage()
    expect(res).toEqual({
      success: true,
      message: "Profile photo removed.",
    })
    expect(updateSetMock).toHaveBeenCalledWith({ image: null })
    expect(deleteMock).toHaveBeenCalledTimes(1)
  })

  it("clears external OAuth avatar without deleting from images table", async () => {
    authMock.mockResolvedValue({
      user: {
        id: "user-1",
        isAnonymous: false,
        image: "https://avatars.githubusercontent.com/u/12345",
      },
    })

    const res = await removeUserImage()
    expect(res.success).toBe(true)
    expect(updateSetMock).toHaveBeenCalledWith({ image: null })
    expect(deleteMock).not.toHaveBeenCalled()
  })

  it("returns a clean error when the transaction fails", async () => {
    authMock.mockResolvedValue({
      user: { id: "user-1", isAnonymous: false, image: null },
    })
    transactionMock.mockRejectedValueOnce(new Error("db error"))

    expect(await removeUserImage()).toEqual({
      success: false,
      message: "Failed to remove profile photo.",
    })
  })
})
