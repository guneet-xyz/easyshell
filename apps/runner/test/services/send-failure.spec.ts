// Real tRPC client against a real HTTP server, so the errors look as they do live.

import http from "node:http"
import type { AddressInfo } from "node:net"
import { createTRPCClient, httpBatchLink } from "@trpc/client"
import { afterEach, describe, expect, it } from "vitest"

import {
  describeSendFailure,
  rejectForeignAnswer,
} from "../../src/services/send-failure"

const LEARNER_OUTPUT = "learner-output-7f3a"

let server: http.Server | undefined

afterEach(() => {
  server?.closeAllConnections()
  server?.close()
})

async function failureFor(
  handler: http.RequestListener,
  timeoutMs = 5_000,
): Promise<unknown> {
  server = http.createServer(handler)
  await new Promise<void>((resolve) =>
    server!.listen(0, "127.0.0.1", () => resolve()),
  )
  const { port } = server.address() as AddressInfo
  return send(`http://127.0.0.1:${port}`, timeoutMs)
}

async function send(url: string, timeoutMs = 5_000): Promise<unknown> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = createTRPCClient<any>({
    links: [
      httpBatchLink({
        url,
        fetch: async (input, init) =>
          rejectForeignAnswer(
            await fetch(input, {
              ...init,
              signal: AbortSignal.timeout(timeoutMs),
            }),
          ),
      }),
    ],
  }) as unknown as { report: { mutate: (input: object) => Promise<unknown> } }
  try {
    await client.report.mutate({})
  } catch (err) {
    return describeSendFailure(err)
  }
  throw new Error("expected the request to fail")
}

function trpcError(code: string, httpStatus: number): http.RequestListener {
  return (_req, res) => {
    res.writeHead(httpStatus, { "content-type": "application/json" })
    res.end(
      JSON.stringify([
        {
          error: {
            message: `Failed query: ... params: ${LEARNER_OUTPUT}`,
            code: -32603,
            data: { code, httpStatus, path: "report" },
          },
        },
      ]),
    )
  }
}

describe("describeSendFailure", () => {
  it.each([
    ["UNAUTHORIZED", 401, "auth"],
    ["BAD_REQUEST", 400, "refused"],
    ["FORBIDDEN", 403, "refused"],
    ["PAYLOAD_TOO_LARGE", 413, "refused"],
    ["INTERNAL_SERVER_ERROR", 500, "error"],
    ["TOO_MANY_REQUESTS", 429, "unavailable"],
    ["NOT_FOUND", 404, "unavailable"],
  ])("describes %s without the error's message", async (code, status, kind) => {
    expect(await failureFor(trpcError(code, status))).toEqual({ kind, code })
  })

  it.each([
    ["text/html", "<html></html>", 200, "HTTP_200"],
    ["text/html", "<html></html>", 401, "HTTP_401"],
    ["text/html", "<html></html>", 403, "HTTP_403"],
    ["text/html", "<html></html>", 502, "HTTP_502"],
    ["application/json", '{"error":"forbidden"}', 403, "NO_ANSWER"],
    ["application/json", '{"error":"unauthorized"}', 401, "NO_ANSWER"],
  ])(
    "never takes a proxy's own answer (%s %s, HTTP %i) for the coordinator's",
    async (type, body, status, code) => {
      expect(
        await failureFor((_req, res) => {
          res.writeHead(status, { "content-type": type })
          res.end(body)
        }),
      ).toEqual({ kind: "unavailable", code })
    },
  )

  it("describes a proxy that finds the result too large", async () => {
    expect(
      await failureFor((_req, res) => {
        res.writeHead(413, { "content-type": "text/html" })
        res.end("<html></html>")
      }),
    ).toEqual({ kind: "error", code: "HTTP_413" })
  })

  it("describes a coordinator that isn't running", async () => {
    server = http.createServer()
    await new Promise<void>((resolve) =>
      server!.listen(0, "127.0.0.1", () => resolve()),
    )
    const { port } = server.address() as AddressInfo
    await new Promise((resolve) => server!.close(resolve))
    expect(await send(`http://127.0.0.1:${port}`)).toEqual({
      kind: "unavailable",
      code: "ECONNREFUSED",
    })
  })

  it("describes a coordinator that doesn't answer", async () => {
    expect(await failureFor(() => undefined, 50)).toEqual({
      kind: "unavailable",
      code: "TIMEOUT",
    })
  })
})
