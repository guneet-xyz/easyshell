import { describe, expect, it } from "vitest"

import {
  sanitizeJsonForPostgres,
  sanitizeTextForPostgres,
} from "../../src/services/sanitize-pg"

describe("services/sanitize-pg", () => {
  describe("sanitizeTextForPostgres", () => {
    it("returns clean strings unchanged (including empty, UTF-8, and control chars other than NUL)", () => {
      expect(sanitizeTextForPostgres("")).toBe("")
      expect(sanitizeTextForPostgres("hello\n\t\r world 🚀")).toBe(
        "hello\n\t\r world 🚀",
      )
    })

    it("strips all U+0000 occurrences including gzip binary headers and all-NUL strings", () => {
      expect(sanitizeTextForPostgres("\u0000")).toBe("")
      expect(sanitizeTextForPostgres("\u0000a\u0000b\u0000")).toBe("ab")

      const gzipHeader = Buffer.from([
        0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0xff, 0x61, 0x62,
      ]).toString("utf8")
      expect(gzipHeader).toContain("\u0000")

      const cleaned = sanitizeTextForPostgres(gzipHeader)
      expect(cleaned).not.toContain("\u0000")
      expect(cleaned).toContain("ab")
    })
  })

  it("replaces unpaired surrogates, which jsonb refuses, and keeps real pairs", () => {
    expect(sanitizeTextForPostgres("a\ud800b\udfffc 🚀")).toBe(
      "a\ufffdb\ufffdc 🚀",
    )
    // Removing a NUL can put two halves together.
    expect(sanitizeTextForPostgres("\ud83d\u0000\ude80")).toBe("🚀")
    expect(sanitizeJsonForPostgres({ fs: { "k\udc00": ["v\ud800"] } })).toEqual(
      { fs: { "k\ufffd": ["v\ufffd"] } },
    )
  })

  describe("sanitizeJsonForPostgres", () => {
    it("recursively strips NUL bytes from nested objects, keys, arrays, and strings without mutating input", () => {
      const input = {
        stdout: "out\u0000put\n",
        stderr: "err\u0000or",
        exit_code: 0,
        passed: false,
        nullable: null,
        nested: {
          "present.tar.gz": "\x1f\x8b\x08\u0000\u0000payload",
          "only-zeros.bin": "\u0000\u0000\u0000",
          "key\u0000name": "val\u0000ue",
        },
        checks: [
          {
            name: "check\u00001",
            passed: false,
            message: "bad\u0000byte",
            weight: 10,
          },
        ],
      }

      const sanitized = sanitizeJsonForPostgres(input)

      // Input is untouched
      expect(input.stdout).toContain("\u0000")
      expect(input.nested["present.tar.gz"]).toContain("\u0000")

      // Output has zero NUL bytes anywhere in serialized JSON
      const serialized = JSON.stringify(sanitized)
      expect(serialized).not.toContain("\\u0000")
      expect(serialized).not.toContain("\u0000")

      // Preserves keys (even for all-NUL binary files) and non-string primitives
      expect(sanitized).toEqual({
        stdout: "output\n",
        stderr: "error",
        exit_code: 0,
        passed: false,
        nullable: null,
        nested: {
          "present.tar.gz": "\x1f\x8b\x08payload",
          "only-zeros.bin": "",
          keyname: "value",
        },
        checks: [
          {
            name: "check1",
            passed: false,
            message: "badbyte",
            weight: 10,
          },
        ],
      })
      expect(Object.keys(sanitized.nested)).toContain("present.tar.gz")
      expect(Object.keys(sanitized.nested)).toContain("only-zeros.bin")
    })

    it("preserves Date instances and primitives", () => {
      const d = new Date("2026-12-20T00:00:00.000Z")
      expect(sanitizeJsonForPostgres(d)).toBe(d)
      expect(sanitizeJsonForPostgres(42)).toBe(42)
      expect(sanitizeJsonForPostgres(true)).toBe(true)
      expect(sanitizeJsonForPostgres(null)).toBeNull()
      expect(sanitizeJsonForPostgres(undefined)).toBeUndefined()
    })

    it("handles __proto__ and NUL-obfuscated __pro\\0to__ keys safely without prototype pollution", () => {
      const raw: Record<string, unknown> = {}
      Object.defineProperty(raw, "__proto__", {
        value: { polluted: "yes\u0000" },
        enumerable: true,
        writable: true,
        configurable: true,
      })
      raw["__pro\u0000to__"] = "file\u0000content"

      const sanitized = sanitizeJsonForPostgres(raw)

      expect(Object.prototype.hasOwnProperty.call(sanitized, "__proto__")).toBe(
        true,
      )
      expect(
        Object.getOwnPropertyDescriptor(sanitized, "__proto__")?.value,
      ).toBe("filecontent")
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    })
  })
})
