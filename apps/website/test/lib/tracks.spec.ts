import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { LEGACY_SERIES_REDIRECTS } from "@/lib/legacy-redirects"
import {
  computeTrackProgress,
  defineTrackDomain,
  getAllTracks,
  getSeriesForTrack,
  getTrackBySlug,
  getTracksForProblem,
  getTracksForSeries,
  resolveDomainProblemSlugs,
  TRACK_REGISTRY,
  type CertificationTrack,
} from "@/lib/tracks"

import { SeriesList } from "../../../../packages/problems/data/series"
import { wiki_pages } from "../../../../packages/problems/data/wiki"

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..")
const PROBLEMS_DIR = path.join(REPO_ROOT, "packages/problems/data/problems")
const WIKI_PAGES_DIR = path.join(REPO_ROOT, "packages/problems/data/wiki/pages")

function getDiskProblemSlugs(): Set<string> {
  return new Set(
    fs
      .readdirSync(PROBLEMS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  )
}

function getActiveAndRetiredSlugs(): {
  active: Set<string>
  retired: Set<string>
} {
  const active = new Set<string>()
  const retired = new Set<string>()
  for (const slug of getDiskProblemSlugs()) {
    const configText = fs.readFileSync(
      path.join(PROBLEMS_DIR, slug, "config.ts"),
      "utf8",
    )
    if (/\bretired:\s*true\b/.test(configText)) {
      retired.add(slug)
    } else {
      active.add(slug)
    }
  }
  return { active, retired }
}

describe("certification tracks registry & many-to-many Series <-> Tracks composition", () => {
  it("exposes LFCS and CKAD via getAllTracks() and getTrackBySlug()", () => {
    const tracks = getAllTracks()
    expect(tracks.length).toBeGreaterThanOrEqual(2)
    expect(tracks.some((t) => t.slug === "lfcs")).toBe(true)
    expect(tracks.some((t) => t.slug === "ckad")).toBe(true)

    const lfcs = getTrackBySlug("lfcs")
    expect(lfcs).toBeDefined()
    expect(lfcs?.code).toBe("LFCS")
    expect(getTrackBySlug("nonexistent-track")).toBeUndefined()
  })

  it("composes LFCS and CKAD domains strictly from topic-only Series slugs with weights summing to 100", () => {
    const seriesSlugsOnDisk = new Set(SeriesList.map((s) => s.slug))

    const lfcs = getTrackBySlug("lfcs")!
    expect(
      lfcs.domains.map((d) => ({
        slug: d.slug,
        weight: d.weight,
        seriesSlugs: d.seriesSlugs,
      })),
    ).toEqual([
      {
        slug: "essential-commands",
        weight: 20,
        seriesSlugs: [
          "shell-basics",
          "file-management",
          "text-surgery",
          "linux-essential-tools",
        ],
      },
      {
        slug: "users-and-groups",
        weight: 10,
        seriesSlugs: ["linux-users-and-permissions"],
      },
      {
        slug: "operations-and-deployment",
        weight: 25,
        seriesSlugs: ["linux-systemd-and-operations", "log-detective"],
      },
      {
        slug: "networking",
        weight: 25,
        seriesSlugs: ["linux-networking-and-firewalls", "talking-to-servers"],
      },
      {
        slug: "storage",
        weight: 20,
        seriesSlugs: ["linux-storage-and-lvm", "archive-janitor"],
      },
    ])

    const ckad = getTrackBySlug("ckad")!
    expect(
      ckad.domains.map((d) => ({
        slug: d.slug,
        weight: d.weight,
        seriesSlugs: d.seriesSlugs,
      })),
    ).toEqual([
      {
        slug: "application-design-and-build",
        weight: 20,
        seriesSlugs: ["k8s-workloads-and-storage"],
      },
      {
        slug: "application-deployment",
        weight: 20,
        seriesSlugs: ["k8s-deployments-and-packaging"],
      },
      {
        slug: "application-observability",
        weight: 15,
        seriesSlugs: ["k8s-observability-and-debugging"],
      },
      {
        slug: "application-environment-config-security",
        weight: 25,
        seriesSlugs: ["k8s-config-and-security"],
      },
      {
        slug: "services-and-networking",
        weight: 20,
        seriesSlugs: ["k8s-services-and-networking"],
      },
    ])

    for (const track of Object.values(TRACK_REGISTRY)) {
      const totalWeight = track.domains.reduce((sum, d) => sum + d.weight, 0)
      expect(totalWeight).toBe(100)

      const uniqueDomainSlugs = new Set(track.domains.map((d) => d.slug))
      expect(uniqueDomainSlugs.size).toBe(track.domains.length)

      for (const domain of track.domains) {
        expect(domain.keyConcepts.length).toBeGreaterThan(0)
        expect(domain.seriesSlugs.length).toBeGreaterThan(0)
        for (const seriesSlug of domain.seriesSlugs) {
          expect(seriesSlugsOnDisk.has(seriesSlug)).toBe(true)
        }
        expect(domain.problemSlugs).toEqual(
          resolveDomainProblemSlugs(domain.seriesSlugs),
        )
      }
    }
  })

  it("derives ONLY active non-retired problem slugs across every Track domain", () => {
    const { active, retired } = getActiveAndRetiredSlugs()

    for (const track of getAllTracks()) {
      for (const domain of track.domains) {
        expect(domain.problemSlugs.length).toBeGreaterThan(0)
        for (const slug of domain.problemSlugs) {
          expect(active.has(slug), `${track.slug}/${domain.slug}:${slug}`).toBe(
            true,
          )
          expect(
            retired.has(slug),
            `Retired slug ${slug} leaked into ${track.slug}/${domain.slug}`,
          ).toBe(false)
        }
      }
    }
  })

  it("supports true many-to-many Series <-> Tracks lookups: a Series referenced by 2 Tracks returns BOTH tracks from getTracksForSeries() and getTracksForProblem()", () => {
    const customSeries = [
      {
        slug: "shared-networking",
        sections: [
          {
            title: "Core",
            description: "Shared networking labs",
            problems: ["net-lab-1", "net-lab-2"],
          },
        ],
      },
      {
        slug: "k8s-only",
        sections: [
          {
            title: "Pods",
            description: "K8s pods",
            problems: ["k8s-pod-1"],
          },
        ],
      },
    ]

    const trackA: CertificationTrack = {
      slug: "track-a",
      code: "TRKA",
      title: "Track A",
      shortTitle: "Track A",
      provider: "Test",
      description: "First track",
      exam: {
        duration: "2 hours",
        format: "Performance-based",
        passingScore: 67,
        passingScoreLabel: "67%",
        domainCountLabel: "1 domain",
      },
      domains: [
        defineTrackDomain(
          {
            slug: "net-a",
            name: "Networking A",
            weight: 100,
            description: "Net A",
            keyConcepts: [],
            seriesSlugs: ["shared-networking"],
          },
          customSeries,
        ),
      ],
    }

    const trackB: CertificationTrack = {
      slug: "track-b",
      code: "TRKB",
      title: "Track B",
      shortTitle: "Track B",
      provider: "Test",
      description: "Second track",
      exam: {
        duration: "2 hours",
        format: "Performance-based",
        passingScore: 66,
        passingScoreLabel: "66%",
        domainCountLabel: "2 domains",
      },
      domains: [
        defineTrackDomain(
          {
            slug: "net-b",
            name: "Networking B",
            weight: 50,
            description: "Net B",
            keyConcepts: [],
            seriesSlugs: ["shared-networking"],
          },
          customSeries,
        ),
        defineTrackDomain(
          {
            slug: "k8s-b",
            name: "Kubernetes B",
            weight: 50,
            description: "K8s B",
            keyConcepts: [],
            seriesSlugs: ["k8s-only"],
          },
          customSeries,
        ),
      ],
    }

    const tracks = [trackA, trackB]

    // Shared series returns BOTH tracks
    expect(
      getTracksForSeries("shared-networking", tracks).map((t) => t.slug),
    ).toEqual(["track-a", "track-b"])

    // Problem inside the shared series returns BOTH tracks
    expect(getTracksForProblem("net-lab-1", tracks).map((t) => t.slug)).toEqual(
      ["track-a", "track-b"],
    )
    expect(getTracksForProblem("net-lab-2", tracks).map((t) => t.slug)).toEqual(
      ["track-a", "track-b"],
    )

    // Single-track series/problem returns only Track B
    expect(getTracksForSeries("k8s-only", tracks).map((t) => t.slug)).toEqual([
      "track-b",
    ])
    expect(getTracksForProblem("k8s-pod-1", tracks).map((t) => t.slug)).toEqual(
      ["track-b"],
    )

    // Track -> Series lookup returns all composed series in order
    expect(getSeriesForTrack("track-b", tracks)).toEqual([
      "shared-networking",
      "k8s-only",
    ])
    expect(getSeriesForTrack("unknown", tracks)).toEqual([])
    expect(getTracksForSeries("unknown", tracks)).toEqual([])
    expect(getTracksForProblem("unknown", tracks)).toEqual([])
  })

  it("exposes accurate production helpers getTracksForSeries(), getTracksForProblem(), and getSeriesForTrack()", () => {
    expect(getSeriesForTrack("lfcs")).toEqual([
      "shell-basics",
      "file-management",
      "text-surgery",
      "linux-essential-tools",
      "linux-users-and-permissions",
      "linux-systemd-and-operations",
      "log-detective",
      "linux-networking-and-firewalls",
      "talking-to-servers",
      "linux-storage-and-lvm",
      "archive-janitor",
    ])
    expect(getSeriesForTrack("ckad")).toEqual([
      "k8s-workloads-and-storage",
      "k8s-deployments-and-packaging",
      "k8s-observability-and-debugging",
      "k8s-config-and-security",
      "k8s-services-and-networking",
    ])

    expect(
      getTracksForSeries("linux-systemd-and-operations").map((t) => t.slug),
    ).toEqual(["lfcs"])
    expect(
      getTracksForSeries("k8s-workloads-and-storage").map((t) => t.slug),
    ).toEqual(["ckad"])
    // Standalone topic series (not yet composed into a track) return empty cleanly
    expect(getTracksForSeries("sre-incidents")).toEqual([])
    expect(getTracksForSeries("data-wrangling")).toEqual([])

    expect(
      getTracksForProblem("systemd-broken-service").map((t) => t.slug),
    ).toEqual(["lfcs"])
    expect(
      getTracksForProblem("ckad-init-sidecar-pod").map((t) => t.slug),
    ).toEqual(["ckad"])
  })

  it("wires all 8 live PID 1 systemd Firecracker VM labs (#142-#149) and 20 Stage B2-B4 LFCS VM labs (#150-#169) into LFCS domains via Series composition", () => {
    const lfcs = getTrackBySlug("lfcs")!
    const { active } = getActiveAndRetiredSlugs()

    const expectedByDomain: Record<string, ReadonlyArray<string>> = {
      "operations-and-deployment": [
        "systemd-broken-service",
        "systemd-timer-log-rotator",
        "systemd-dropin-override-triage",
        "systemd-socket-activation",
        "systemd-resource-cgroup-limits",
        "systemd-dependency-ordering-boot",
        "systemd-template-multi-instance",
        "systemd-path-unit-watcher",
        "lfcs-sysctl-kernel-tuning",
        "lfcs-journald-persist-and-targets",
        "lfcs-at-and-batch-scheduling",
        "lfcs-podman-container-lifecycle",
        "lfcs-podman-build-containerfile",
        "lfcs-podman-systemd-quadlet",
      ],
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
    }

    for (const [domainSlug, slugs] of Object.entries(expectedByDomain)) {
      const domain = lfcs.domains.find((d) => d.slug === domainSlug)
      expect(domain).toBeDefined()
      if (!domain) continue
      expect(domain.stageNote).toContain("100% LFCS syllabus coverage")
      expect(domain.stageNote).toContain("Firecracker VM")
      for (const slug of slugs) {
        expect(domain.problemSlugs).toContain(slug)
        expect(active.has(slug)).toBe(true)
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
      const track = getTrackBySlug(trackSlug)!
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

  it("wires all active airgapped k3s CKAD Firecracker VM labs across the 5 official CKAD domains (20/20/15/25/20, 66% pass)", () => {
    const ckad = getTrackBySlug("ckad")!
    expect(ckad.code).toBe("CKAD")
    expect(ckad.exam.passingScore).toBe(66)

    const { active } = getActiveAndRetiredSlugs()
    const allCkadSlugs = new Set(ckad.domains.flatMap((d) => d.problemSlugs))
    const progress = computeTrackProgress(ckad, active, [
      "ckad-init-sidecar-pod",
    ])
    expect(allCkadSlugs.size).toBe(25)
    expect(progress.total).toBe(25)
    expect(progress.solved).toBe(1)
    expect(progress.nextProblem).toBe("ckad-cronjob-and-pvc-backup")

    for (const slug of [
      "k8s-job-parallelism-and-deadline",
      "k8s-adapter-sidecar-logging",
      "k8s-static-pv-pvc-reclaim",
      "k8s-canary-traffic-split",
      "k8s-kustomize-overlays-deploy",
      "k8s-rollout-pause-scale-strategy",
      "k8s-oomkilled-and-pending-triage",
      "k8s-api-deprecation-migration",
      "k8s-exec-tcp-probes-and-events",
      "k8s-resourcequota-and-limitrange",
      "k8s-crd-and-custom-resource",
      "k8s-sa-token-fsgroup-capabilities",
      "k8s-headless-service-and-coredns",
      "k8s-cross-ns-networkpolicy-egress",
      "k8s-ingress-and-multiport-service",
    ]) {
      expect(allCkadSlugs.has(slug)).toBe(true)
    }
  })
})

describe("legacy series 308 permanent redirects", () => {
  it("defines permanent (308) redirects for all 5 legacy series URLs pointing to valid active routes", () => {
    const activeSeriesSlugs = new Set(SeriesList.map((s) => s.slug))
    const activeTrackSlugs = new Set(getAllTracks().map((t) => t.slug))

    expect(LEGACY_SERIES_REDIRECTS).toEqual([
      {
        source: "/series/lfcs-labs",
        destination: "/tracks/lfcs",
        permanent: true,
      },
      {
        source: "/series/ckad-labs",
        destination: "/tracks/ckad",
        permanent: true,
      },
      {
        source: "/series/systemd-operations",
        destination: "/series/linux-systemd-and-operations",
        permanent: true,
      },
      {
        source: "/series/parsing",
        destination: "/series/data-wrangling",
        permanent: true,
      },
      {
        source: "/series/secrets-and-ciphers",
        destination: "/series/secrets-and-integrity",
        permanent: true,
      },
    ])

    for (const redirect of LEGACY_SERIES_REDIRECTS) {
      expect(redirect.permanent).toBe(true)
      const legacySlug = redirect.source.replace(/^\/series\//, "")
      expect(activeSeriesSlugs.has(legacySlug)).toBe(false)

      if (redirect.destination.startsWith("/tracks/")) {
        const destTrack = redirect.destination.replace(/^\/tracks\//, "")
        expect(activeTrackSlugs.has(destTrack)).toBe(true)
      } else if (redirect.destination.startsWith("/series/")) {
        const destSeries = redirect.destination.replace(/^\/series\//, "")
        expect(activeSeriesSlugs.has(destSeries)).toBe(true)
      }
    }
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
        seriesSlugs: ["series-a"],
        problemSlugs: ["prob-1", "prob-2"],
      },
      {
        slug: "domain-b",
        name: "Domain B",
        weight: 30,
        description: "Second domain with upcoming lab",
        keyConcepts: [{ command: "id", summary: "User identity" }],
        seriesSlugs: ["series-b"],
        problemSlugs: ["upcoming-only"],
      },
      {
        slug: "domain-c",
        name: "Domain C",
        weight: 30,
        description: "Third domain sharing a lab with Domain A",
        keyConcepts: [{ command: "ss", summary: "Sockets" }],
        seriesSlugs: ["series-c"],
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

    expect(progress.total).toBe(3)
    expect(progress.solved).toBe(1)
    expect(progress.overallPercentage).toBe(33)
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
    expect(progress.weightedReadiness).toBe(50)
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

  it("resolves LFCS track cleanly against active disk slugs (skipping retired cat-out-loud)", () => {
    const lfcs = getTrackBySlug("lfcs")!
    const { active } = getActiveAndRetiredSlugs()
    const progress = computeTrackProgress(lfcs, active, ["say-hello"])

    expect(progress.total).toBe(121)
    expect(progress.solved).toBe(1)
    expect(progress.nextProblem).toBe("dear-diary")
    expect(progress.domains).toHaveLength(5)
  })
})
