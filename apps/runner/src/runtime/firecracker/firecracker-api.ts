// ==========================================
// Firecracker Management REST API client over Unix domain socket.
//
// Strictly vsock-only: intentionally exposes ZERO `/network-interfaces`
// configuration so guest microVMs never receive a TAP device or network stack.
// ==========================================

import http from "node:http"

import { openUnixSocketNoFollow, type OpenedUnixSocket } from "./unix-socket"

const DEFAULT_API_TIMEOUT_MS = 5_000
const DEFAULT_SNAPSHOT_CREATE_TIMEOUT_MS = 30_000
const DEFAULT_SNAPSHOT_LOAD_TIMEOUT_MS = 15_000
const MAX_API_RESPONSE_BYTES = 256 * 1024

export interface FirecrackerMachineConfig {
  vcpu_count: number
  mem_size_mib: number
  smt?: boolean
}

export interface FirecrackerBootSource {
  kernel_image_path: string
  boot_args: string
  initrd_path?: string
}

export interface FirecrackerDrive {
  drive_id: string
  path_on_host: string
  is_root_device: boolean
  is_read_only: boolean
  partuuid?: string
}

export interface FirecrackerVsock {
  guest_cid: number
  uds_path: string
}

export type FirecrackerActionType =
  "InstanceStart" | "SendCtrlAltDel" | "FlushMetrics"

export type FirecrackerVmState = "Paused" | "Resumed"

export type FirecrackerSnapshotType = "Full" | "Diff"

export interface FirecrackerSnapshotCreateParams {
  snapshot_type: FirecrackerSnapshotType
  snapshot_path: string
  mem_file_path: string
  sync_snapshot_files?: boolean
}

export interface FirecrackerSnapshotMemBackend {
  backend_type: "File"
  backend_path: string
}

export interface FirecrackerSnapshotLoadParams {
  snapshot_path: string
  mem_backend: FirecrackerSnapshotMemBackend
  enable_diff_snapshots?: boolean
  track_dirty_pages?: boolean
  resume_vm?: boolean
}

export interface FirecrackerInstanceInfo {
  id?: string
  state?: string
  vmm_version?: string
  app_name?: string
}

export class FirecrackerApiError extends Error {
  readonly statusCode: number
  readonly faultMessage?: string
  readonly method: string
  readonly apiPath: string

  constructor(args: {
    method: string
    apiPath: string
    statusCode: number
    faultMessage?: string
    rawBody?: string
  }) {
    const detail =
      args.faultMessage ?? (args.rawBody?.trim() || "unknown error")
    super(
      `Firecracker API ${args.method} ${args.apiPath} failed (HTTP ${args.statusCode}): ${detail}`,
    )
    this.name = "FirecrackerApiError"
    this.statusCode = args.statusCode
    this.faultMessage = args.faultMessage
    this.method = args.method
    this.apiPath = args.apiPath
  }
}

export interface FirecrackerApiClientOptions {
  socketPath: string
  defaultTimeoutMs?: number
}

export class FirecrackerApiClient {
  private readonly socketPath: string
  private readonly defaultTimeoutMs: number

  constructor(opts: FirecrackerApiClientOptions) {
    this.socketPath = opts.socketPath
    this.defaultTimeoutMs = opts.defaultTimeoutMs ?? DEFAULT_API_TIMEOUT_MS
  }

  async putMachineConfig(
    config: FirecrackerMachineConfig,
    timeoutMs?: number,
  ): Promise<void> {
    await this.request(
      "PUT",
      "/machine-config",
      {
        vcpu_count: config.vcpu_count,
        mem_size_mib: config.mem_size_mib,
        smt: config.smt ?? false,
      },
      timeoutMs,
    )
  }

  async putBootSource(
    bootSource: FirecrackerBootSource,
    timeoutMs?: number,
  ): Promise<void> {
    await this.request(
      "PUT",
      "/boot-source",
      {
        kernel_image_path: bootSource.kernel_image_path,
        boot_args: bootSource.boot_args,
        ...(bootSource.initrd_path !== undefined
          ? { initrd_path: bootSource.initrd_path }
          : {}),
      },
      timeoutMs,
    )
  }

  async putDrive(drive: FirecrackerDrive, timeoutMs?: number): Promise<void> {
    // Firecracker's REST API restricts resource IDs strictly to `[a-zA-Z0-9_]`.
    if (!/^[a-zA-Z0-9_]{1,64}$/.test(drive.drive_id)) {
      throw new Error(`Invalid Firecracker drive_id "${drive.drive_id}"`)
    }
    await this.request(
      "PUT",
      `/drives/${encodeURIComponent(drive.drive_id)}`,
      {
        drive_id: drive.drive_id,
        path_on_host: drive.path_on_host,
        is_root_device: drive.is_root_device,
        is_read_only: drive.is_read_only,
        ...(drive.partuuid !== undefined ? { partuuid: drive.partuuid } : {}),
      },
      timeoutMs,
    )
  }

  async putVsock(vsock: FirecrackerVsock, timeoutMs?: number): Promise<void> {
    if (!Number.isInteger(vsock.guest_cid) || vsock.guest_cid < 3) {
      throw new Error(
        `Invalid Firecracker guest_cid "${String(vsock.guest_cid)}": must be an integer >= 3`,
      )
    }
    await this.request(
      "PUT",
      "/vsock",
      {
        guest_cid: vsock.guest_cid,
        uds_path: vsock.uds_path,
      },
      timeoutMs,
    )
  }

  async putAction(
    actionType: FirecrackerActionType,
    timeoutMs?: number,
  ): Promise<void> {
    await this.request(
      "PUT",
      "/actions",
      { action_type: actionType },
      timeoutMs,
    )
  }

  async startInstance(timeoutMs?: number): Promise<void> {
    await this.putAction("InstanceStart", timeoutMs)
  }

  async sendCtrlAltDel(timeoutMs?: number): Promise<void> {
    await this.putAction("SendCtrlAltDel", timeoutMs)
  }

  async patchVmState(
    state: FirecrackerVmState,
    timeoutMs?: number,
  ): Promise<void> {
    await this.request("PATCH", "/vm", { state }, timeoutMs)
  }

  async createSnapshot(
    params: FirecrackerSnapshotCreateParams,
    timeoutMs = DEFAULT_SNAPSHOT_CREATE_TIMEOUT_MS,
  ): Promise<void> {
    if (!params.snapshot_path.trim()) {
      throw new Error("Firecracker snapshot_path must be non-empty")
    }
    if (!params.mem_file_path.trim()) {
      throw new Error("Firecracker mem_file_path must be non-empty")
    }
    await this.request(
      "PUT",
      "/snapshot/create",
      {
        snapshot_type: params.snapshot_type,
        snapshot_path: params.snapshot_path,
        mem_file_path: params.mem_file_path,
        ...(params.sync_snapshot_files !== undefined
          ? { sync_snapshot_files: params.sync_snapshot_files }
          : {}),
      },
      timeoutMs,
    )
  }

  async loadSnapshot(
    params: FirecrackerSnapshotLoadParams,
    timeoutMs = DEFAULT_SNAPSHOT_LOAD_TIMEOUT_MS,
  ): Promise<void> {
    if (!params.snapshot_path.trim()) {
      throw new Error("Firecracker snapshot_path must be non-empty")
    }
    if (!params.mem_backend.backend_path.trim()) {
      throw new Error("Firecracker mem_backend.backend_path must be non-empty")
    }
    await this.request(
      "PUT",
      "/snapshot/load",
      {
        snapshot_path: params.snapshot_path,
        mem_backend: {
          backend_type: params.mem_backend.backend_type,
          backend_path: params.mem_backend.backend_path,
        },
        ...(params.enable_diff_snapshots !== undefined
          ? { enable_diff_snapshots: params.enable_diff_snapshots }
          : {}),
        ...(params.track_dirty_pages !== undefined
          ? { track_dirty_pages: params.track_dirty_pages }
          : {}),
        ...(params.resume_vm !== undefined
          ? { resume_vm: params.resume_vm }
          : {}),
      },
      timeoutMs,
    )
  }

  async getInstanceInfo(timeoutMs?: number): Promise<FirecrackerInstanceInfo> {
    const raw = await this.request("GET", "/", undefined, timeoutMs)
    if (!raw.trim()) return {}
    try {
      return JSON.parse(raw) as FirecrackerInstanceInfo
    } catch {
      return {}
    }
  }

  private request(
    method: "GET" | "PUT" | "PATCH",
    apiPath: string,
    body: unknown,
    timeoutMs = this.defaultTimeoutMs,
  ): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      let openedSocket: OpenedUnixSocket
      try {
        openedSocket = openUnixSocketNoFollow(this.socketPath)
      } catch (err: unknown) {
        reject(err instanceof Error ? err : new Error(String(err)))
        return
      }

      const payload =
        body !== undefined ? Buffer.from(JSON.stringify(body), "utf8") : null
      let settled = false

      const finishResolve = (text: string): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        openedSocket.close()
        resolve(text)
      }

      const finishReject = (err: Error): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        openedSocket.close()
        reject(err)
      }

      const headers: Record<string, string | number> = {
        Accept: "application/json",
      }
      if (payload !== null) {
        headers["Content-Type"] = "application/json"
        headers["Content-Length"] = payload.length
      }

      const req = http.request(
        {
          socketPath: openedSocket.connectPath,
          path: apiPath,
          method,
          headers,
          // Never pool keep-alive sockets under transient `/proc/self/fd/<fd>` keys.
          agent: false,
        },
        (res) => {
          const chunks: Buffer[] = []
          let received = 0

          res.on("data", (chunk: Buffer) => {
            received += chunk.length
            if (received > MAX_API_RESPONSE_BYTES) {
              req.destroy()
              finishReject(
                new Error(
                  `Firecracker API ${method} ${apiPath} response exceeded ${MAX_API_RESPONSE_BYTES} bytes`,
                ),
              )
              return
            }
            chunks.push(chunk)
          })

          res.on("end", () => {
            const rawBody = Buffer.concat(chunks).toString("utf8")
            const statusCode = res.statusCode ?? 0
            if (statusCode >= 200 && statusCode < 300) {
              finishResolve(rawBody)
              return
            }
            let faultMessage: string | undefined
            if (rawBody.trim()) {
              try {
                const parsed = JSON.parse(rawBody) as {
                  fault_message?: unknown
                }
                if (typeof parsed.fault_message === "string") {
                  faultMessage = parsed.fault_message
                }
              } catch {
                // Fall back to rawBody.
              }
            }
            finishReject(
              new FirecrackerApiError({
                method,
                apiPath,
                statusCode,
                faultMessage,
                rawBody,
              }),
            )
          })

          res.on("error", (err) => {
            finishReject(err)
          })
        },
      )

      const timer = setTimeout(() => {
        req.destroy()
        finishReject(
          new Error(
            `Firecracker API ${method} ${apiPath} timed out after ${timeoutMs}ms`,
          ),
        )
      }, timeoutMs)

      req.on("error", (err) => {
        finishReject(err)
      })

      if (payload !== null) {
        req.write(payload)
      }
      req.end()
    })
  }
}
