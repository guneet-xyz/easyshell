import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { LabMeta } from "@/app/tracks/[slug]/_components/lab-row"
import type { BrowseProblemItem } from "@/lib/browse-filters"

vi.mock("@/env", () => ({
  env: {
    LOG_LEVEL: "silent",
    NODE_ENV: "test",
  },
}))

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    className?: string
  }) => React.createElement("a", { href, ...rest }, children),
}))

const { LabRow } = await import("@/app/tracks/[slug]/_components/lab-row")
const { Problems } = await import("@/components/problems")
const { getRuntimeBadgeMeta, RuntimeBadge } =
  await import("@/components/runtime-badge")
const { TooltipProvider } = await import("@/components/ui/tooltip")

describe("RuntimeBadge & k8s-cluster UI badges", () => {
  it("maps k8s-cluster to a crisp WCAG AA cyan K8s VM badge instead of Alpine", () => {
    const k8sMeta = getRuntimeBadgeMeta("k8s-cluster")
    expect(k8sMeta.label).toBe("K8s VM")
    expect(k8sMeta.className).toContain("cyan")
    expect(k8sMeta.className).toContain("text-cyan-800")
    expect(k8sMeta.className).toContain("dark:text-cyan-300")

    expect(getRuntimeBadgeMeta("linux-systemd").label).toBe("Linux VM")
    expect(getRuntimeBadgeMeta("linux-systemd").className).toContain("purple")
    expect(getRuntimeBadgeMeta("linux-container").label).toBe("Ubuntu")
    expect(getRuntimeBadgeMeta("linux-container").className).toContain("amber")
    expect(getRuntimeBadgeMeta("alpine-shell").label).toBe("Alpine")

    const html = renderToStaticMarkup(
      React.createElement(RuntimeBadge, {
        runtime: "k8s-cluster",
        size: "sm",
      }),
    )
    expect(html).toContain("K8s VM")
    expect(html).toContain('data-runtime-badge="k8s-cluster"')
    expect(html).not.toContain("Alpine")
  })

  it("renders K8s VM and dynamic track badges cleanly inside Problems rows", () => {
    const problems: Array<BrowseProblemItem> = [
      {
        id: 201,
        slug: "ckad-pod-readiness-probe",
        title: "Fix Pod Readiness Probe",
        description: "Repair the HTTP readiness probe on `web`.",
        difficulty: "medium",
        tags: ["kubernetes", "probes"],
        runtime: "k8s-cluster",
        grading_mode: "live_verify",
        seriesSlugs: ["ckad-labs"],
        seriesNames: ["CKAD Hands-On Labs"],
        trackSlugs: ["ckad"],
      },
      {
        id: 142,
        slug: "systemd-broken-service",
        title: "Fix a Broken Systemd Service",
        description: "Diagnose and restart the failed systemd unit.",
        difficulty: "easy",
        tags: ["systemd"],
        runtime: "linux-systemd",
        grading_mode: "live_verify",
        seriesSlugs: ["systemd-operations"],
        seriesNames: ["Systemd Operations"],
        trackSlugs: ["lfcs"],
      },
      {
        id: 104,
        slug: "lfcs-fix-broken-nginx",
        title: "Fix Broken Nginx",
        description: "Fix nginx config.",
        difficulty: "medium",
        tags: ["nginx"],
        runtime: "linux-container",
        grading_mode: "live_verify",
        seriesSlugs: ["lfcs-labs"],
        seriesNames: ["LFCS Hands-On Labs"],
        trackSlugs: ["lfcs"],
      },
      {
        id: 1,
        slug: "say-hello",
        title: "Say Hello",
        description: "Print hello.",
        difficulty: "easy",
        tags: ["shell-basics"],
        runtime: "alpine-shell",
        grading_mode: "script",
        seriesSlugs: ["shell-basics"],
        seriesNames: ["Shell Basics"],
        trackSlugs: ["lfcs"],
      },
    ]

    const html = renderToStaticMarkup(
      React.createElement(
        TooltipProvider,
        null,
        React.createElement(Problems, { problems }),
      ),
    )

    expect(html).toContain('data-runtime-badge="k8s-cluster"')
    expect(html).toContain("K8s VM")
    expect(html).toContain("CKAD")
    expect(html).toContain('data-runtime-badge="linux-systemd"')
    expect(html).toContain("Linux VM")
    expect(html).toContain('data-runtime-badge="linux-container"')
    expect(html).toContain("Ubuntu")
    // Default alpine-shell rows stay compact without an Alpine runtime badge
    expect(html).not.toContain('data-runtime-badge="alpine-shell"')
    expect(html).not.toContain(">Alpine<")
  })

  it("renders K8s VM badge in track syllabus LabRow instead of falling through to Alpine", () => {
    const k8sLab: LabMeta = {
      id: 205,
      slug: "ckad-network-policy-lockdown",
      title: "Lock Down Pod Traffic with NetworkPolicy",
      description: "Restrict ingress to `api` pods in namespace `prod`.",
      difficulty: "hard",
      runtime: "k8s-cluster",
      terminal_mode: "pty",
      grading_mode: "live_verify",
    }

    const k8sHtml = renderToStaticMarkup(
      React.createElement(LabRow, { lab: k8sLab, trackSlug: "ckad" }),
    )
    expect(k8sHtml).toContain("K8s VM")
    expect(k8sHtml).toContain('data-runtime-badge="k8s-cluster"')
    expect(k8sHtml).toContain("text-cyan-800")
    expect(k8sHtml).toContain("dark:text-cyan-300")
    expect(k8sHtml).toContain("Live Verify")
    expect(k8sHtml).toContain("PTY")
    expect(k8sHtml).not.toContain("Alpine")

    const systemdLab: LabMeta = {
      ...k8sLab,
      id: 142,
      slug: "systemd-broken-service",
      title: "Broken Systemd Service",
      runtime: "linux-systemd",
    }
    const systemdHtml = renderToStaticMarkup(
      React.createElement(LabRow, { lab: systemdLab, trackSlug: "lfcs" }),
    )
    expect(systemdHtml).toContain("Linux VM")
    expect(systemdHtml).toContain('data-runtime-badge="linux-systemd"')
    expect(systemdHtml).not.toContain("Alpine")

    const alpineLab: LabMeta = {
      ...k8sLab,
      id: 1,
      slug: "say-hello",
      title: "Say Hello",
      runtime: "alpine-shell",
      grading_mode: "script",
      terminal_mode: "line",
    }
    const alpineHtml = renderToStaticMarkup(
      React.createElement(LabRow, { lab: alpineLab, trackSlug: "lfcs" }),
    )
    expect(alpineHtml).toContain("Alpine")
    expect(alpineHtml).toContain('data-runtime-badge="alpine-shell"')
  })
})
