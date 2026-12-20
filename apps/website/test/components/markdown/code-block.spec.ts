import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

// ── Import the SUTs after mocks are registered ───────────────────────────────

const {
  CodeBlock,
  copyTextToClipboard,
  extractCodeLanguage,
  extractCodeLanguageFromChildren,
} = await import("@/components/markdown/code-block")
const { customComponents } = await import("@/mdx-components")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("extractCodeLanguage", () => {
  it("extracts the language name from hljs and language-* class names", () => {
    expect(extractCodeLanguage("hljs language-json")).toBe("json")
    expect(extractCodeLanguage("language-bash")).toBe("bash")
    expect(extractCodeLanguage("hljs language-yaml extra")).toBe("yaml")
    expect(extractCodeLanguage("hljs language-c++")).toBe("c++")
  })

  it("returns undefined for missing or non-language class names", () => {
    expect(extractCodeLanguage(undefined)).toBeUndefined()
    expect(extractCodeLanguage("")).toBeUndefined()
    expect(extractCodeLanguage("hljs")).toBeUndefined()
    expect(extractCodeLanguage("rounded-md bg-neutral-200")).toBeUndefined()
  })
})

describe("extractCodeLanguageFromChildren", () => {
  it("extracts language from a React <code> element child", () => {
    const child = React.createElement("code", {
      className: "hljs language-nginx",
    })
    expect(extractCodeLanguageFromChildren(child)).toBe("nginx")
  })

  it("returns undefined for non-element or unlabeled children", () => {
    expect(extractCodeLanguageFromChildren("plain text")).toBeUndefined()
    expect(extractCodeLanguageFromChildren(null)).toBeUndefined()
    expect(
      extractCodeLanguageFromChildren(React.createElement("code", {})),
    ).toBeUndefined()
  })
})

describe("copyTextToClipboard", () => {
  it("happy path: writes text to clipboard and returns true", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const ok = await copyTextToClipboard("echo hello", { writeText })

    expect(ok).toBe(true)
    expect(writeText).toHaveBeenCalledWith("echo hello")
  })

  it("failure path: returns false without throwing when clipboard is unavailable or rejects", async () => {
    expect(await copyTextToClipboard("echo hello", undefined)).toBe(false)

    const writeText = vi.fn().mockRejectedValue(new Error("permission denied"))
    expect(await copyTextToClipboard("echo hello", { writeText })).toBe(false)
  })
})

describe("CodeBlock and customComponents rendering", () => {
  it("renders fenced code with language pill and copy button outside <pre> while preserving specificity classes", () => {
    const CodeComponent = customComponents.code as React.ComponentType<{
      className?: string
      children?: React.ReactNode
    }>
    const html = renderToStaticMarkup(
      React.createElement(
        CodeBlock,
        null,
        React.createElement(
          CodeComponent,
          { className: "hljs language-json" },
          React.createElement("span", { className: "hljs-attr" }, '"PORT"'),
        ),
      ),
    )

    expect(html).toContain(">json</span>")
    expect(html).toContain('aria-label="Copy code to clipboard"')
    expect(html).toContain("opacity-75")
    expect(html).toContain("hover:opacity-100")
    expect(html).toContain("focus-visible:opacity-100")
    expect(html).not.toContain("opacity-0")
    expect(html).toContain("hljs language-json")
    expect(html).toContain("hljs-attr")
    expect(html).toContain("[&amp;&gt;code]:border-0")
    expect(html).toContain("dark:[&amp;&gt;code]:border-0")
    expect(html).toContain("dark:[&amp;&gt;code]:bg-transparent")
    expect(html).toContain("dark:[&amp;&gt;code]:text-inherit")
    // Ensure the language badge is placed outside <pre> so selection doesn't copy it
    expect(html.indexOf(">json</span>")).toBeLessThan(html.indexOf("<pre"))
  })

  // Deliberate behavior upgrade (Issue #555): Light inline <code> pills now use
  // a crisper subtle bordered surface (`border border-neutral-200/90 bg-neutral-100`)
  // while preserving `dark:bg-neutral-800` and `<pre><code>` specificity resets.
  it("renders inline <code> with pill classes and no language badge or copy button", () => {
    const CodeComponent = customComponents.code as React.ComponentType<{
      className?: string
      children?: React.ReactNode
    }>
    const html = renderToStaticMarkup(
      React.createElement(CodeComponent, null, "ls -la"),
    )

    expect(html).toContain("border-neutral-200/90")
    expect(html).toContain("bg-neutral-100")
    expect(html).toContain("dark:border-transparent")
    expect(html).toContain("dark:bg-neutral-800")
    expect(html).toContain("ls -la")
    expect(html).not.toContain("Copy code")
  })
})
