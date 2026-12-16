import {
  DEFAULT_PROBLEM_RUNTIME,
  type ProblemRuntime,
} from "@easyshell/problems/schema"

import type {
  HealthCheckOptions,
  RecoverOrphansContext,
  RecoverOrphansResult,
  RuntimeBackend,
} from "./types"

export class UnsupportedRuntimeError extends Error {
  readonly requestedRuntime: string
  readonly supportedRuntimes: readonly ProblemRuntime[]

  constructor(
    requestedRuntime: string,
    supportedRuntimes: readonly ProblemRuntime[],
  ) {
    const supportedList =
      supportedRuntimes.length > 0
        ? supportedRuntimes.join(", ")
        : "none registered"
    super(
      `Unsupported runtime "${requestedRuntime}": no runtime backend registered (supported: ${supportedList})`,
    )
    this.name = "UnsupportedRuntimeError"
    this.requestedRuntime = requestedRuntime
    this.supportedRuntimes = [...supportedRuntimes]
  }
}

export interface ExpiredSessionEntry {
  backend: RuntimeBackend
  instanceName: string
}

/**
 * Maps EasyShell `ProblemRuntime` values to registered `RuntimeBackend`
 * implementations and fans out lifecycle hooks (`initAll`, `checkHealthAll`,
 * `recoverOrphansAll`).
 */
export class RuntimeRegistry {
  private readonly backends: RuntimeBackend[] = []
  private readonly byName = new Map<string, RuntimeBackend>()
  private readonly byRuntime = new Map<ProblemRuntime, RuntimeBackend>()

  constructor(backends: readonly RuntimeBackend[] = []) {
    for (const backend of backends) {
      this.register(backend)
    }
  }

  register(backend: RuntimeBackend): void {
    if (!backend.name.trim()) {
      throw new Error("RuntimeBackend name must be non-empty")
    }
    if (this.byName.has(backend.name)) {
      throw new Error(`RuntimeBackend "${backend.name}" is already registered`)
    }
    if (backend.supportedRuntimes.length === 0) {
      throw new Error(
        `RuntimeBackend "${backend.name}" must declare at least one supported runtime`,
      )
    }

    // Validate all runtimes before mutating internal maps so failed registration is atomic.
    const seenInBackend = new Set<ProblemRuntime>()
    for (const runtime of backend.supportedRuntimes) {
      if (seenInBackend.has(runtime)) {
        throw new Error(
          `RuntimeBackend "${backend.name}" lists duplicate runtime "${runtime}"`,
        )
      }
      seenInBackend.add(runtime)
      const existing = this.byRuntime.get(runtime)
      if (existing) {
        throw new Error(
          `Runtime "${runtime}" is already registered by backend "${existing.name}"`,
        )
      }
    }

    this.backends.push(backend)
    this.byName.set(backend.name, backend)
    for (const runtime of backend.supportedRuntimes) {
      this.byRuntime.set(runtime, backend)
    }
  }

  /**
   * Resolves the backend responsible for `runtime`. When `runtime` is omitted
   * or `undefined`, defaults to `DEFAULT_PROBLEM_RUNTIME` (`"alpine-shell"`).
   * Throws `UnsupportedRuntimeError` if no backend handles the runtime.
   */
  getBackend(runtime?: string): RuntimeBackend {
    const resolved = runtime ?? DEFAULT_PROBLEM_RUNTIME
    const backend = this.byRuntime.get(resolved as ProblemRuntime)
    if (!backend) {
      throw new UnsupportedRuntimeError(resolved, this.getSupportedRuntimes())
    }
    return backend
  }

  /**
   * Resolves a backend for an optional stored SQLite runtime, falling back to
   * the sole registered backend when `runtime` is null/undefined on single-backend
   * hosts (e.g. a KVM-only runner cleaning up legacy/unlabeled rows).
   */
  resolveBackendOrSole(runtime?: string | null): RuntimeBackend {
    if (runtime !== undefined && runtime !== null) {
      return this.getBackend(runtime)
    }
    const defaultBackend = this.byRuntime.get(DEFAULT_PROBLEM_RUNTIME)
    if (defaultBackend) return defaultBackend
    if (this.backends.length === 1) {
      return this.backends[0]!
    }
    throw new UnsupportedRuntimeError(
      DEFAULT_PROBLEM_RUNTIME,
      this.getSupportedRuntimes(),
    )
  }

  hasRuntime(runtime: string): boolean {
    return this.byRuntime.has(runtime as ProblemRuntime)
  }

  getBackendByName(name: string): RuntimeBackend | undefined {
    return this.byName.get(name)
  }

  getBackends(): readonly RuntimeBackend[] {
    return [...this.backends]
  }

  getSupportedRuntimes(): ProblemRuntime[] {
    return Array.from(this.byRuntime.keys())
  }

  async initAll(): Promise<void> {
    for (const backend of this.backends) {
      await backend.init()
    }
  }

  async checkHealthAll(opts?: HealthCheckOptions): Promise<void> {
    await Promise.all(this.backends.map((backend) => backend.checkHealth(opts)))
  }

  async recoverOrphansAll(
    ctx: RecoverOrphansContext,
  ): Promise<RecoverOrphansResult> {
    let removedNetworks = 0
    for (const backend of this.backends) {
      const res = await backend.recoverOrphans(ctx)
      removedNetworks += res.removedNetworks
    }
    return { removedNetworks }
  }

  async listExpiredSessionsAll(nowMs?: number): Promise<ExpiredSessionEntry[]> {
    const entries: ExpiredSessionEntry[] = []
    const seen = new Set<string>()
    for (const backend of this.backends) {
      const expired = await backend.listExpiredSessions(nowMs)
      for (const instanceName of expired) {
        if (seen.has(instanceName)) continue
        seen.add(instanceName)
        entries.push({ backend, instanceName })
      }
    }
    return entries
  }
}
