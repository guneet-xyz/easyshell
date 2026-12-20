import fs from "node:fs"
import http from "node:http"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  FirecrackerApiClient,
  FirecrackerApiError,
} from "../../../src/runtime/firecracker/firecracker-api"

const tempDirs: string[] = []
const openServers: http.Server[] = []

function makeSocketPath(prefix: string): string {
  fs.mkdirSync("/tmp/opencode", { recursive: true })
  const dir = fs.mkdtempSync(`/tmp/opencode/${prefix}-`)
  tempDirs.push(dir)
  return path.join(dir, "firecracker.socket")
}

afterEach(async () => {
  while (openServers.length > 0) {
    const srv = openServers.pop()!
    await new Promise<void>((resolve) => srv.close(() => resolve()))
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe("firecracker/firecracker-api", () => {
  it("sends exact machine-config, boot-source, rootfs + read-only agent drives, vsock, and action payloads with ZERO network-interfaces", async () => {
    const sockPath = makeSocketPath("fc-api-ok")
    const calls: Array<{ method: string; path: string; body: unknown }> = []

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (c: Buffer) => chunks.push(c))
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8")
        const body = raw ? (JSON.parse(raw) as unknown) : undefined
        calls.push({
          method: req.method ?? "",
          path: req.url ?? "",
          body,
        })
        if (req.method === "GET" && req.url === "/") {
          res.writeHead(200, { "content-type": "application/json" })
          res.end(
            JSON.stringify({
              id: "vm-1",
              state: "Running",
              vmm_version: "1.10.0",
            }),
          )
          return
        }
        res.writeHead(204)
        res.end()
      })
    })
    openServers.push(server)
    await new Promise<void>((resolve) => server.listen(sockPath, resolve))

    const api = new FirecrackerApiClient({ socketPath: sockPath })

    await api.putMachineConfig({ vcpu_count: 2, mem_size_mib: 512 })
    await api.putBootSource({
      kernel_image_path: "/vmlinux",
      boot_args: "console=ttyS0 reboot=k panic=1 pci=off init=/sbin/init",
    })
    await api.putDrive({
      drive_id: "rootfs",
      path_on_host: "/rootfs.ext4",
      is_root_device: true,
      is_read_only: false,
    })
    await api.putDrive({
      drive_id: "agent",
      path_on_host: "/agent.ext4",
      is_root_device: false,
      is_read_only: true,
    })
    await api.putDrive({
      drive_id: "disk_0",
      path_on_host: "/disk-0.raw",
      is_root_device: false,
      is_read_only: false,
    })
    await api.putDrive({
      drive_id: "disk_1",
      path_on_host: "/disk-1.raw",
      is_root_device: false,
      is_read_only: false,
    })
    await api.putVsock({
      guest_cid: 42,
      uds_path: "/run/v.sock",
    })
    await api.startInstance()
    await api.sendCtrlAltDel()
    const info = await api.getInstanceInfo()

    expect(info).toEqual({
      id: "vm-1",
      state: "Running",
      vmm_version: "1.10.0",
    })

    expect(calls).toEqual([
      {
        method: "PUT",
        path: "/machine-config",
        body: { vcpu_count: 2, mem_size_mib: 512, smt: false },
      },
      {
        method: "PUT",
        path: "/boot-source",
        body: {
          kernel_image_path: "/vmlinux",
          boot_args: "console=ttyS0 reboot=k panic=1 pci=off init=/sbin/init",
        },
      },
      {
        method: "PUT",
        path: "/drives/rootfs",
        body: {
          drive_id: "rootfs",
          path_on_host: "/rootfs.ext4",
          is_root_device: true,
          is_read_only: false,
        },
      },
      {
        method: "PUT",
        path: "/drives/agent",
        body: {
          drive_id: "agent",
          path_on_host: "/agent.ext4",
          is_root_device: false,
          is_read_only: true,
        },
      },
      {
        method: "PUT",
        path: "/drives/disk_0",
        body: {
          drive_id: "disk_0",
          path_on_host: "/disk-0.raw",
          is_root_device: false,
          is_read_only: false,
        },
      },
      {
        method: "PUT",
        path: "/drives/disk_1",
        body: {
          drive_id: "disk_1",
          path_on_host: "/disk-1.raw",
          is_root_device: false,
          is_read_only: false,
        },
      },
      {
        method: "PUT",
        path: "/vsock",
        body: { guest_cid: 42, uds_path: "/run/v.sock" },
      },
      {
        method: "PUT",
        path: "/actions",
        body: { action_type: "InstanceStart" },
      },
      {
        method: "PUT",
        path: "/actions",
        body: { action_type: "SendCtrlAltDel" },
      },
      {
        method: "GET",
        path: "/",
        body: undefined,
      },
    ])

    // Confirm zero /network-interfaces calls were ever made
    expect(calls.some((c) => c.path.includes("network-interfaces"))).toBe(false)
  })

  it("parses Firecracker fault_message errors and validates drive_id / guest_cid / timeouts", async () => {
    const sockPath = makeSocketPath("fc-api-err")
    let hang = false

    const server = http.createServer((req, res) => {
      if (hang) return
      req.resume()
      req.on("end", () => {
        res.writeHead(400, { "content-type": "application/json" })
        res.end(
          JSON.stringify({
            fault_message: "Invalid memory size: must be positive",
          }),
        )
      })
    })
    openServers.push(server)
    await new Promise<void>((resolve) => server.listen(sockPath, resolve))

    const api = new FirecrackerApiClient({ socketPath: sockPath })

    let caught: unknown
    try {
      await api.putMachineConfig({ vcpu_count: 1, mem_size_mib: 0 })
    } catch (err: unknown) {
      caught = err
    }

    expect(caught).toBeInstanceOf(FirecrackerApiError)
    const apiErr = caught as FirecrackerApiError
    expect(apiErr.statusCode).toBe(400)
    expect(apiErr.faultMessage).toBe("Invalid memory size: must be positive")
    expect(apiErr.message).toContain("HTTP 400")
    expect(apiErr.message).toContain("Invalid memory size")

    await expect(
      api.putDrive({
        drive_id: "../bad",
        path_on_host: "/x",
        is_root_device: false,
        is_read_only: true,
      }),
    ).rejects.toThrow(/Invalid Firecracker drive_id/)

    await expect(
      api.putDrive({
        drive_id: "disk-0",
        path_on_host: "/disk-0.raw",
        is_root_device: false,
        is_read_only: false,
      }),
    ).rejects.toThrow(/Invalid Firecracker drive_id/)

    await expect(
      api.putVsock({ guest_cid: 2, uds_path: "/run/v.sock" }),
    ).rejects.toThrow(/Invalid Firecracker guest_cid/)

    hang = true
    await expect(api.startInstance(50)).rejects.toThrow(/timed out/)
  })

  it("connects to Firecracker API socket paths exceeding Linux's 108-byte sun_path limit via O_PATH", async () => {
    fs.mkdirSync("/tmp/opencode", { recursive: true })
    const root = fs.mkdtempSync("/tmp/opencode/fc-api-long-")
    tempDirs.push(root)

    const shortSock = path.join(root, "fc.sock")
    const deepDir = path.join(
      root,
      "vm-pool/chroot/firecracker/easyshell-550e8400-e29b-41d4-a716-446655440000/root",
    )
    fs.mkdirSync(deepDir, { recursive: true })
    const longSock = path.join(deepDir, "fc.sock")
    expect(Buffer.byteLength(longSock, "utf8")).toBeGreaterThan(108)

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ id: "long-path-vm", state: "Running" }))
    })
    openServers.push(server)
    await new Promise<void>((resolve) => server.listen(shortSock, resolve))
    fs.renameSync(shortSock, longSock)

    const api = new FirecrackerApiClient({ socketPath: longSock })
    const info = await api.getInstanceInfo()
    expect(info.id).toBe("long-path-vm")

    // Regular file (non-socket) MUST be rejected with ENOTSOCK
    const regFile = path.join(root, "not-a-socket")
    fs.writeFileSync(regFile, "x")
    await expect(
      new FirecrackerApiClient({ socketPath: regFile }).getInstanceInfo(),
    ).rejects.toMatchObject({ code: "ENOTSOCK" })
  })

  it("sends PATCH /vm, PUT /snapshot/create, and PUT /snapshot/load payloads and validates inputs/errors", async () => {
    const sockPath = makeSocketPath("fc-api-snap")
    const calls: Array<{ method: string; path: string; body: unknown }> = []
    let failNext = false

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (c: Buffer) => chunks.push(c))
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8")
        const body = raw ? (JSON.parse(raw) as unknown) : undefined
        calls.push({
          method: req.method ?? "",
          path: req.url ?? "",
          body,
        })
        if (failNext) {
          failNext = false
          res.writeHead(400, { "content-type": "application/json" })
          res.end(
            JSON.stringify({
              fault_message: "Load snapshot error: CRC mismatch",
            }),
          )
          return
        }
        res.writeHead(204)
        res.end()
      })
    })
    openServers.push(server)
    await new Promise<void>((resolve) => server.listen(sockPath, resolve))

    const api = new FirecrackerApiClient({ socketPath: sockPath })

    await api.patchVmState("Paused")
    await api.createSnapshot({
      snapshot_type: "Full",
      snapshot_path: "/snapshot.vmstate",
      mem_file_path: "/snapshot.mem",
    })
    await api.patchVmState("Resumed")
    await api.loadSnapshot({
      snapshot_path: "/snapshot.vmstate",
      mem_backend: {
        backend_type: "File",
        backend_path: "/snapshot.mem",
      },
      resume_vm: true,
    })
    await api.loadSnapshot({
      snapshot_path: "/snapshot.vmstate",
      mem_backend: {
        backend_type: "File",
        backend_path: "/snapshot.mem",
      },
      enable_diff_snapshots: false,
      track_dirty_pages: false,
      resume_vm: true,
    })

    expect(calls).toEqual([
      { method: "PATCH", path: "/vm", body: { state: "Paused" } },
      {
        method: "PUT",
        path: "/snapshot/create",
        body: {
          snapshot_type: "Full",
          snapshot_path: "/snapshot.vmstate",
          mem_file_path: "/snapshot.mem",
        },
      },
      { method: "PATCH", path: "/vm", body: { state: "Resumed" } },
      {
        method: "PUT",
        path: "/snapshot/load",
        body: {
          snapshot_path: "/snapshot.vmstate",
          mem_backend: {
            backend_type: "File",
            backend_path: "/snapshot.mem",
          },
          resume_vm: true,
        },
      },
      {
        method: "PUT",
        path: "/snapshot/load",
        body: {
          snapshot_path: "/snapshot.vmstate",
          mem_backend: {
            backend_type: "File",
            backend_path: "/snapshot.mem",
          },
          enable_diff_snapshots: false,
          track_dirty_pages: false,
          resume_vm: true,
        },
      },
    ])

    // Validation errors reject synchronously without calling the socket
    await expect(
      api.createSnapshot({
        snapshot_type: "Full",
        snapshot_path: "  ",
        mem_file_path: "/snapshot.mem",
      }),
    ).rejects.toThrow(/snapshot_path must be non-empty/)
    await expect(
      api.createSnapshot({
        snapshot_type: "Full",
        snapshot_path: "/snapshot.vmstate",
        mem_file_path: "",
      }),
    ).rejects.toThrow(/mem_file_path must be non-empty/)
    await expect(
      api.loadSnapshot({
        snapshot_path: "",
        mem_backend: { backend_type: "File", backend_path: "/snapshot.mem" },
      }),
    ).rejects.toThrow(/snapshot_path must be non-empty/)
    await expect(
      api.loadSnapshot({
        snapshot_path: "/snapshot.vmstate",
        mem_backend: { backend_type: "File", backend_path: " " },
      }),
    ).rejects.toThrow(/mem_backend\.backend_path must be non-empty/)

    // Fault response surfaces as FirecrackerApiError
    failNext = true
    await expect(
      api.loadSnapshot({
        snapshot_path: "/snapshot.vmstate",
        mem_backend: { backend_type: "File", backend_path: "/snapshot.mem" },
        resume_vm: true,
      }),
    ).rejects.toMatchObject({
      name: "FirecrackerApiError",
      statusCode: 400,
      faultMessage: "Load snapshot error: CRC mismatch",
    })
  })
})
