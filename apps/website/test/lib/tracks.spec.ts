import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  computeTrackProgress,
  getAllTracks,
  getTrackBySlug,
  TRACK_REGISTRY,
  type CertificationTrack,
} from "@/lib/tracks"

import { wiki_pages } from "../../../../packages/problems/data/wiki"

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..")
const PROBLEMS_DIR = path.join(REPO_ROOT, "packages/problems/data/problems")
const WIKI_PAGES_DIR = path.join(REPO_ROOT, "packages/problems/data/wiki/pages")

/**
 * LFCS Stage A labs authored in parallel (#470). They resolve dynamically once
 * present on disk and are skipped gracefully before #470 merges.
 */
const UPCOMING_LFCS_PROBLEM_SLUGS = new Set([
  "lfcs-team-shared-directory",
  "lfcs-fix-broken-nginx",
])

function getDiskProblemSlugs(): Set<string> {
  return new Set(
    fs
      .readdirSync(PROBLEMS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  )
}

describe("certification tracks registry", () => {
  it("exposes LFCS via getAllTracks() and getTrackBySlug()", () => {
    const tracks = getAllTracks()
    expect(tracks.length).toBeGreaterThanOrEqual(1)
    expect(tracks.some((t) => t.slug === "lfcs")).toBe(true)

    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()
    expect(lfcs?.code).toBe("LFCS")
    expect(getTrackBySlug("nonexistent-track")).toBeUndefined()
  })

  it("defines the 5 official LFCS domains with weights summing to 100", () => {
    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()
    if (!lfcs) return

    expect(
      lfcs.domains.map((d) => ({ slug: d.slug, weight: d.weight })),
    ).toEqual([
      { slug: "essential-commands", weight: 20 },
      { slug: "users-and-groups", weight: 10 },
      { slug: "operations-and-deployment", weight: 25 },
      { slug: "networking", weight: 25 },
      { slug: "storage", weight: 20 },
    ])

    for (const track of Object.values(TRACK_REGISTRY)) {
      const totalWeight = track.domains.reduce((sum, d) => sum + d.weight, 0)
      expect(totalWeight).toBe(100)

      const uniqueDomainSlugs = new Set(track.domains.map((d) => d.slug))
      expect(uniqueDomainSlugs.size).toBe(track.domains.length)

      for (const domain of track.domains) {
        expect(domain.keyConcepts.length).toBeGreaterThan(0)
      }
    }
  })

  it("references only real problem slugs on disk (or known upcoming LFCS labs)", () => {
    const diskSlugs = getDiskProblemSlugs()
    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()
    if (!lfcs) return

    const invalidSlugs: Array<string> = []
    let existingCount = 0

    for (const domain of lfcs.domains) {
      for (const slug of domain.problemSlugs) {
        if (diskSlugs.has(slug)) {
          existingCount += 1
        } else if (!UPCOMING_LFCS_PROBLEM_SLUGS.has(slug)) {
          invalidSlugs.push(`${domain.slug}:${slug}`)
        }
      }
    }

    expect(invalidSlugs).toEqual([])
    expect(existingCount).toBeGreaterThan(20)
  })

  it("wires all 8 live PID 1 systemd Firecracker VM labs (#142-#149) into LFCS operations-and-deployment", () => {
    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()
    if (!lfcs) return

    const opsDomain = lfcs.domains.find(
      (d) => d.slug === "operations-and-deployment",
    )
    expect(opsDomain).toBeDefined()
    if (!opsDomain) return

    const expectedSystemdSlugs = [
      "systemd-broken-service",
      "systemd-timer-log-rotator",
      "systemd-dropin-override-triage",
      "systemd-socket-activation",
      "systemd-resource-cgroup-limits",
      "systemd-dependency-ordering-boot",
      "systemd-template-multi-instance",
      "systemd-path-unit-watcher",
    ]

    const diskSlugs = getDiskProblemSlugs()
    for (const slug of expectedSystemdSlugs) {
      expect(opsDomain.problemSlugs).toContain(slug)
      expect(diskSlugs.has(slug)).toBe(true)
      const configText = fs.readFileSync(
        path.join(PROBLEMS_DIR, slug, "config.ts"),
        "utf8",
      )
      expect(configText).toContain('runtime: "linux-systemd"')
    }

    expect(opsDomain.stageNote).toContain("PID 1 systemd")
    expect(opsDomain.stageNote).toContain("Firecracker VM")
    expect(opsDomain.stageNote).not.toContain(
      "Labs requiring live PID 1 systemd",
    )

    const progress = computeTrackProgress(lfcs, diskSlugs, expectedSystemdSlugs)
    const opsProgress = progress.domains.find(
      (d) => d.domainSlug === "operations-and-deployment",
    )
    expect(opsProgress?.solved).toBe(8)
    for (const slug of expectedSystemdSlugs) {
      expect(opsProgress?.availableSlugs).toContain(slug)
      expect(opsProgress?.solvedSlugs).toContain(slug)
    }
  })

  it("wires all 20 Stage B2-B4 LFCS Firecracker VM labs (#150-#169) across storage, networking, and operations-and-deployment", () => {
    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()
    if (!lfcs) return

    const diskSlugs = getDiskProblemSlugs()
    const expectedByDomain: Record<string, ReadonlyArray<string>> = {
      storage: [
        "lfcs-partition-ext4-fstab",
        "lfcs-xfs-mount-options-grow",
        "lfcs-lvm-provision-stack",
        "lfcs-lvm-online-extend",
        "lfcs-lvm-snapshot-backup",
        "lfcs-swap-partition-and-file",
        "lfcs-fstab-and-ext4-repair",
        "lfcs-bind-mount-and-mount-options",
      ],
      networking: [
        "lfcs-ufw-host-firewall",
        "lfcs-nftables-ruleset-persistence",
        "lfcs-ip-routing-and-netns-nat",
        "lfcs-netplan-live-apply",
        "lfcs-live-tcpdump-and-ss-triage",
        "lfcs-chrony-and-timedatectl",
      ],
      "operations-and-deployment": [
        "lfcs-sysctl-kernel-tuning",
        "lfcs-journald-persist-and-targets",
        "lfcs-at-and-batch-scheduling",
        "lfcs-podman-container-lifecycle",
        "lfcs-podman-build-containerfile",
        "lfcs-podman-systemd-quadlet",
      ],
    }

    for (const [domainSlug, slugs] of Object.entries(expectedByDomain)) {
      const domain = lfcs.domains.find((d) => d.slug === domainSlug)
      expect(domain).toBeDefined()
      if (!domain) continue
      expect(domain.stageNote).toContain("100% LFCS syllabus coverage")
      expect(domain.stageNote).toContain("Firecracker VM")
      for (const slug of slugs) {
        expect(domain.problemSlugs).toContain(slug)
        expect(diskSlugs.has(slug)).toBe(true)
        const configText = fs.readFileSync(
          path.join(PROBLEMS_DIR, slug, "config.ts"),
          "utf8",
        )
        expect(configText).toContain('runtime: "linux-systemd"')
        expect(configText).toContain('network_mode: "none"')
      }
    }
  })

  it("links every LFCS and CKAD domain to a registered non-empty wiki study guide", () => {
    const registeredGuides = new Set(
      wiki_pages
        .filter((page) => page.type === "guide")
        .map((page) => page.slug),
    )

    for (const trackSlug of ["lfcs", "ckad"] as const) {
      const track = getTrackBySlug(trackSlug)
      expect(track).toBeDefined()
      if (!track) continue

      for (const domain of track.domains) {
        expect(domain.studyGuideSlug).toBeTruthy()
        expect(registeredGuides.has(domain.studyGuideSlug!)).toBe(true)
        const mdxPath = path.join(
          WIKI_PAGES_DIR,
          `${domain.studyGuideSlug}.mdx`,
        )
        expect(fs.existsSync(mdxPath)).toBe(true)
      }
    }
  })

  it("wires all 10 airgapped k3s CKAD Firecracker VM labs (#170-#179) across the 5 official CKAD domains (20/20/15/25/20, 66% pass)", () => {
    const ckad = getTrackBySlug("ckad")
    expect(ckad).toBeDefined()
    if (!ckad) return

    expect(ckad.code).toBe("CKAD")
    expect(ckad.exam.passingScore).toBe(66)
    expect(
      ckad.domains.map((d) => ({ slug: d.slug, weight: d.weight })),
    ).toEqual([
      { slug: "application-design-and-build", weight: 20 },
      { slug: "application-deployment", weight: 20 },
      { slug: "application-observability", weight: 15 },
      { slug: "application-environment-config-security", weight: 25 },
      { slug: "services-and-networking", weight: 20 },
    ])

    const diskSlugs = getDiskProblemSlugs()
    const expectedByDomain: Record<string, ReadonlyArray<string>> = {
      "application-design-and-build": [
        "ckad-init-sidecar-pod",
        "ckad-cronjob-and-pvc-backup",
      ],
      "application-deployment": [
        "ckad-deployment-rollout-rollback",
        "ckad-helm-chart-upgrade-rollback",
      ],
      "application-observability": [
        "ckad-probes-and-crashloop-triage",
        "ckad-multi-container-logs-and-debug",
      ],
      "application-environment-config-security": [
        "ckad-configmap-secret-projected-vol",
        "ckad-rbac-and-security-context",
      ],
      "services-and-networking": [
        "ckad-service-selector-endpoints-fix",
        "ckad-networkpolicy-zero-trust",
      ],
    }

    for (const [domainSlug, slugs] of Object.entries(expectedByDomain)) {
      const domain = ckad.domains.find((d) => d.slug === domainSlug)
      expect(domain).toBeDefined()
      if (!domain) continue
      expect(domain.problemSlugs).toEqual(slugs)
      for (const slug of slugs) {
        expect(diskSlugs.has(slug)).toBe(true)
        const configText = fs.readFileSync(
          path.join(PROBLEMS_DIR, slug, "config.ts"),
          "utf8",
        )
        expect(configText).toContain('runtime: "k8s-cluster"')
        expect(configText).toContain('grading_mode: "live_verify"')
        expect(configText).toContain('network_mode: "none"')
      }
    }

    const progress = computeTrackProgress(ckad, diskSlugs, [
      "ckad-init-sidecar-pod",
    ])
    expect(progress.total).toBe(10)
    expect(progress.solved).toBe(1)
    expect(progress.nextProblem).toBe("ckad-cronjob-and-pvc-backup")
  })
})

describe("computeTrackProgress", () => {
  const sampleTrack: CertificationTrack = {
    slug: "sample",
    code: "SAMPLE",
    title: "Sample Certification",
    shortTitle: "Sample Track",
    provider: "Test",
    description: "Sample track for unit testing.",
    exam: {
      duration: "2 hours",
      format: "Performance-based",
      passingScore: 67,
      passingScoreLabel: "67% passing score",
      domainCountLabel: "3 domains",
    },
    domains: [
      {
        slug: "domain-a",
        name: "Domain A",
        weight: 40,
        description: "First domain",
        keyConcepts: [{ command: "ls", summary: "List files" }],
        problemSlugs: ["prob-1", "prob-2"],
      },
      {
        slug: "domain-b",
        name: "Domain B",
        weight: 30,
        description: "Second domain with upcoming lab",
        keyConcepts: [{ command: "id", summary: "User identity" }],
        problemSlugs: ["upcoming-only"],
      },
      {
        slug: "domain-c",
        name: "Domain C",
        weight: 30,
        description: "Third domain sharing a lab with Domain A",
        keyConcepts: [{ command: "ss", summary: "Sockets" }],
        problemSlugs: ["prob-2", "prob-3", "upcoming-shared"],
      },
    ],
  }

  it("skips missing/unavailable slugs gracefully and recommends the first unsolved available lab", () => {
    const progress = computeTrackProgress(
      sampleTrack,
      ["prob-1", "prob-2", "prob-3"],
      ["prob-1"],
    )

    // Unique available problems: prob-1, prob-2, prob-3 (prob-2 shared across A and C)
    expect(progress.total).toBe(3)
    expect(progress.solved).toBe(1)
    expect(progress.overallPercentage).toBe(33)

    // Weighted readiness: Domain A = 40 * (1/2) = 20, Domain B = 0 (0 available), Domain C = 30 * (0/2) = 0
    expect(progress.weightedReadiness).toBe(20)
    expect(progress.nextProblem).toBe("prob-2")

    expect(progress.domains).toEqual([
      {
        domainSlug: "domain-a",
        weight: 40,
        availableSlugs: ["prob-1", "prob-2"],
        missingSlugs: [],
        solvedSlugs: ["prob-1"],
        solved: 1,
        total: 2,
        percentage: 50,
      },
      {
        domainSlug: "domain-b",
        weight: 30,
        availableSlugs: [],
        missingSlugs: ["upcoming-only"],
        solvedSlugs: [],
        solved: 0,
        total: 0,
        percentage: 0,
      },
      {
        domainSlug: "domain-c",
        weight: 30,
        availableSlugs: ["prob-2", "prob-3"],
        missingSlugs: ["upcoming-shared"],
        solvedSlugs: [],
        solved: 0,
        total: 2,
        percentage: 0,
      },
    ])
  })

  it("lights up upcoming labs automatically when they appear in availableProblems", () => {
    const progress = computeTrackProgress(
      sampleTrack,
      ["prob-1", "prob-2", "prob-3", "upcoming-only", "upcoming-shared"],
      ["prob-1", "prob-2"],
    )

    expect(progress.total).toBe(5)
    expect(progress.solved).toBe(2)
    expect(progress.overallPercentage).toBe(40)
    // Domain A: 40 * (2/2) = 40; Domain B: 30 * (0/1) = 0; Domain C: 30 * (1/3) = 10 -> 50
    expect(progress.weightedReadiness).toBe(50)
    // Domain A is done, Domain B has upcoming-only unsolved first
    expect(progress.nextProblem).toBe("upcoming-only")
  })

  it("reaches 100% weighted readiness and returns null nextProblem when all available labs are solved", () => {
    const allSlugs = [
      "prob-1",
      "prob-2",
      "prob-3",
      "upcoming-only",
      "upcoming-shared",
    ]
    const progress = computeTrackProgress(sampleTrack, allSlugs, [
      ...allSlugs,
      "unrelated-problem",
    ])

    expect(progress.solved).toBe(5)
    expect(progress.total).toBe(5)
    expect(progress.overallPercentage).toBe(100)
    expect(progress.weightedReadiness).toBe(100)
    expect(progress.nextProblem).toBeNull()
  })

  it("handles empty available problems without NaN or crashes", () => {
    const progress = computeTrackProgress(sampleTrack, [], ["prob-1"])

    expect(progress.solved).toBe(0)
    expect(progress.total).toBe(0)
    expect(progress.overallPercentage).toBe(0)
    expect(progress.weightedReadiness).toBe(0)
    expect(progress.nextProblem).toBeNull()
  })

  it("resolves LFCS track cleanly against actual disk slugs", () => {
    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()
    if (!lfcs) return

    const diskSlugs = getDiskProblemSlugs()
    const progress = computeTrackProgress(lfcs, diskSlugs, ["say-hello"])

    expect(progress.total).toBeGreaterThan(20)
    expect(progress.solved).toBe(1)
    expect(progress.nextProblem).toBe("cat-out-loud")
    expect(progress.domains).toHaveLength(5)
  })
})
