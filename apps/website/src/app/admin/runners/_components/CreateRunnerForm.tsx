"use client"

import { useState } from "react"

import {
  DEFAULT_PROBLEM_RUNTIME,
  PROBLEM_RUNTIMES,
  type ProblemRuntime,
} from "@easyshell/problems/schema"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { createRunner } from "@/lib/server/actions/admin-runners"

import { TokenBanner } from "./TokenBanner"

type CreatedRunner = { runner_id: string; runner_token: string }

const RUNTIME_DESCRIPTIONS: Record<ProblemRuntime, string> = {
  "alpine-shell": "Default lightweight Alpine shell sandbox",
  "linux-container":
    "Unprivileged Ubuntu 24.04 container labs (Stage A LFCS / SRE)",
  "linux-systemd":
    "Full-OS VM / systemd labs on dedicated KVM hosts (Stage B LFCS / SRE)",
  "docker-dind": "Docker-in-Docker container labs",
  "k8s-cluster": "Kubernetes (CKAD / CKA) cluster bastion",
}

export function CreateRunnerForm() {
  const [name, setName] = useState("")
  const [publicUrl, setPublicUrl] = useState("")
  const [region, setRegion] = useState("")
  const [selectedRuntimes, setSelectedRuntimes] = useState<ProblemRuntime[]>([
    DEFAULT_PROBLEM_RUNTIME,
  ])
  const [labelsJson, setLabelsJson] = useState("")
  const [sessionConcurrency, setSessionConcurrency] = useState(64)
  const [submissionConcurrency, setSubmissionConcurrency] = useState(4)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreatedRunner | null>(null)

  function toggleRuntime(runtime: ProblemRuntime) {
    setSelectedRuntimes((prev) =>
      prev.includes(runtime)
        ? prev.filter((r) => r !== runtime)
        : [...prev, runtime],
    )
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      let extraLabels: Record<string, string> = {}
      if (labelsJson.trim().length > 0) {
        try {
          const parsed = JSON.parse(labelsJson) as unknown
          if (
            parsed === null ||
            typeof parsed !== "object" ||
            Array.isArray(parsed)
          ) {
            throw new Error("labels must be a JSON object")
          }
          const entries = Object.entries(parsed as Record<string, unknown>)
          for (const [k, v] of entries) {
            if (typeof v !== "string") {
              throw new Error(`labels.${k} must be a string`)
            }
          }
          extraLabels = parsed as Record<string, string>
        } catch (parseErr) {
          throw new Error(
            `Invalid labels JSON: ${
              parseErr instanceof Error ? parseErr.message : String(parseErr)
            }`,
          )
        }
      }

      const mergedLabels: Record<string, string> = { ...extraLabels }
      if (selectedRuntimes.length > 0) {
        mergedLabels.runtime = selectedRuntimes.join(",")
      }
      const labels =
        Object.keys(mergedLabels).length > 0 ? mergedLabels : undefined

      const result = await createRunner({
        name,
        public_url: publicUrl,
        region: region.trim().length > 0 ? region : undefined,
        labels,
        capabilities: [
          { mode: "session", concurrency: sessionConcurrency },
          { mode: "submission", concurrency: submissionConcurrency },
        ],
      })
      setCreated({
        runner_id: result.runner_id,
        runner_token: result.runner_token,
      })
      setName("")
      setPublicUrl("")
      setRegion("")
      setSelectedRuntimes([DEFAULT_PROBLEM_RUNTIME])
      setLabelsJson("")
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      {created ? (
        <TokenBanner
          runnerId={created.runner_id}
          token={created.runner_token}
          operation="create"
        />
      ) : null}
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="mb-1 block text-sm font-medium">
            Name <span className="text-red-500">*</span>
          </label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="dev-runner-1"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">
            Public URL <span className="text-red-500">*</span>
          </label>
          <Input
            value={publicUrl}
            onChange={(e) => setPublicUrl(e.target.value)}
            required
            type="url"
            placeholder="http://runner-1:4200"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">Region</label>
          <Input
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="us-east-1"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">
            Supported runtimes
          </label>
          <p className="mb-2 text-xs text-gray-500">
            Sets the <code className="font-mono">runtime</code> routing label.
            Runners with no runtime label default to{" "}
            <code className="font-mono">alpine-shell</code> only.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PROBLEM_RUNTIMES.map((runtime) => {
              const checked = selectedRuntimes.includes(runtime)
              return (
                <label
                  key={runtime}
                  className={`flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm ${
                    checked
                      ? "border-blue-500 bg-blue-50/50 dark:bg-blue-950/30"
                      : "border-gray-200 dark:border-gray-700"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRuntime(runtime)}
                    className="mt-1"
                  />
                  <span>
                    <span className="block font-mono text-xs font-semibold">
                      {runtime}
                    </span>
                    <span className="block text-xs text-gray-500">
                      {RUNTIME_DESCRIPTIONS[runtime]}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium">
            Additional labels (JSON)
          </label>
          <Textarea
            value={labelsJson}
            onChange={(e) => setLabelsJson(e.target.value)}
            placeholder='{"tier": "prod"}'
            rows={3}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-sm font-medium">
              Session concurrency <span className="text-red-500">*</span>
            </label>
            <Input
              type="number"
              min={1}
              value={sessionConcurrency}
              onChange={(e) =>
                setSessionConcurrency(parseInt(e.target.value, 10) || 1)
              }
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">
              Submission concurrency <span className="text-red-500">*</span>
            </label>
            <Input
              type="number"
              min={1}
              value={submissionConcurrency}
              onChange={(e) =>
                setSubmissionConcurrency(parseInt(e.target.value, 10) || 1)
              }
              required
            />
          </div>
        </div>
        {error ? (
          <div className="rounded-md border border-red-500 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-900/20 dark:text-red-200">
            {error}
          </div>
        ) : null}
        <Button type="submit" disabled={submitting}>
          {submitting ? "Creating..." : "Create runner"}
        </Button>
      </form>
    </div>
  )
}
