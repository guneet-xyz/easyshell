import { beforeEach, describe, expect, it, vi } from "vitest"

// ── Mocks MUST be registered before importing the SUT ────────────────────────

const { envState } = vi.hoisted(() => ({
  envState: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("@/env", () => ({ env: envState }))

// ── Import the SUT after mocks are registered ────────────────────────────────

const { serializeMdx } = await import("@/lib/server/mdx")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("serializeMdx", () => {
  it("highlights fenced JSON blocks with hljs token classes", async () => {
    const source = [
      "```json",
      "{",
      '  "APP_NAME": "Chirp",',
      '  "PORT": 4000,',
      '  "ENABLED": false',
      "}",
      "```",
    ].join("\n")

    const result = await serializeMdx(source)

    expect(result.compiledSource).toContain("hljs language-json")
    expect(result.compiledSource).toContain("hljs-attr")
    expect(result.compiledSource).toContain("hljs-string")
    expect(result.compiledSource).toContain("hljs-number")
    expect(result.compiledSource).toContain("hljs-literal")
  })

  it("highlights fenced bash and sh blocks with shell tokens", async () => {
    const source = [
      "```bash",
      "# Count matching lines",
      'grep -E "^error" /var/log/syslog | wc -l',
      'echo "Done: $HOME"',
      "```",
      "",
      "```sh",
      "export PORT=4000",
      "```",
    ].join("\n")

    const result = await serializeMdx(source)

    expect(result.compiledSource).toContain("hljs language-bash")
    expect(result.compiledSource).toContain("hljs language-sh")
    expect(result.compiledSource).toContain("hljs-comment")
    expect(result.compiledSource).toContain("hljs-built_in")
    expect(result.compiledSource).toContain("hljs-string")
    expect(result.compiledSource).toContain("hljs-variable")
  })

  it("highlights YAML, INI/conf aliases, nginx, diff, and SQL fences", async () => {
    const source = [
      "```yaml",
      "routes:",
      "  - to: default",
      "    via: 192.168.50.1",
      "```",
      "",
      "```conf",
      "[database]",
      "port = 5432",
      "```",
      "",
      "```nginx",
      "server {",
      "  listen 127.0.0.1:8080;",
      "}",
      "```",
      "",
      "```diff",
      "-old line",
      "+new line",
      "```",
      "",
      "```sql",
      "SELECT id FROM users WHERE active = TRUE;",
      "```",
    ].join("\n")

    const result = await serializeMdx(source)

    expect(result.compiledSource).toContain("hljs language-yaml")
    expect(result.compiledSource).toContain("hljs language-conf")
    expect(result.compiledSource).toContain("hljs language-nginx")
    expect(result.compiledSource).toContain("hljs language-diff")
    expect(result.compiledSource).toContain("hljs language-sql")
    expect(result.compiledSource).toContain("hljs-section")
    expect(result.compiledSource).toContain("hljs-addition")
    expect(result.compiledSource).toContain("hljs-deletion")
    expect(result.compiledSource).toContain("hljs-keyword")
  })

  it("gracefully falls back to plain monospace for unknown fence languages without throwing", async () => {
    const source = [
      "```nonexistent-lang-xyz",
      "custom config = 123",
      "```",
    ].join("\n")

    const result = await serializeMdx(source)

    expect(result.compiledSource).toContain("language-nonexistent-lang-xyz")
    expect(result.compiledSource).toContain("custom config = 123")
    expect(result.compiledSource).not.toContain("hljs-keyword")
    expect(result.compiledSource).not.toContain("hljs-number")
  })

  it("leaves plain unfenced-language blocks and plainText fences unhighlighted", async () => {
    const source = [
      "```",
      "5432",
      "```",
      "",
      "```stdout",
      "Hello, world!",
      "```",
      "",
      "```csv",
      "id,name",
      "1,Alice",
      "```",
    ].join("\n")

    const result = await serializeMdx(source)

    expect(result.compiledSource).toContain("5432")
    expect(result.compiledSource).toContain("Hello, world!")
    expect(result.compiledSource).toContain("1,Alice")
    expect(result.compiledSource).not.toContain("hljs-")
  })

  it("preserves inline code without applying syntax highlighting classes", async () => {
    const source =
      'Run `ls -la` to inspect `{"PORT": 4000}` in the current directory.'

    const result = await serializeMdx(source)

    expect(result.compiledSource).toContain("ls -la")
    expect(result.compiledSource).toContain('{\\"PORT\\": 4000}')
    expect(result.compiledSource).not.toContain("hljs")
  })

  it("failure path: rejects malformed MDX syntax cleanly", async () => {
    const invalidMdx = "# Broken\n\n<UnclosedComponent prop="

    await expect(serializeMdx(invalidMdx)).rejects.toThrow()
  })

  it("failure path: rejects non-string input with a TypeError", async () => {
    await expect(serializeMdx(null as unknown as string)).rejects.toThrow(
      TypeError,
    )
  })
})
