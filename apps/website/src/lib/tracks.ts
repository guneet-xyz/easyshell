import { SeriesList } from "@easyshell/problems/series"

import type { SeriesDefinition } from "@/lib/series"

export interface TrackConcept {
  command: string
  summary: string
}

export interface TrackDomainInput {
  slug: string
  name: string
  /** Official exam weight percentage (domains within a track sum to 100). */
  weight: number
  description: string
  /** Concise quick study notes / key commands for this domain. */
  keyConcepts: ReadonlyArray<TrackConcept>
  /** Ordered Series slugs composing this domain (single source of truth). */
  seriesSlugs: ReadonlyArray<string>
  /** Optional wiki study guide slug (rendered at `/wiki/<studyGuideSlug>`). */
  studyGuideSlug?: string
  /** Honest note on runtime coverage for this domain. */
  stageNote?: string
  /** Subtle indicator when additional labs are still being added to the domain. */
  growingNote?: string
}

export interface TrackDomain extends TrackDomainInput {
  /** Derived ordered unique problem slugs resolved from `seriesSlugs`. */
  problemSlugs: ReadonlyArray<string>
}

export interface TrackExamMeta {
  duration: string
  format: string
  passingScore: number
  passingScoreLabel: string
  domainCountLabel: string
}

export interface CertificationTrack {
  slug: string
  code: string
  title: string
  shortTitle: string
  provider: string
  description: string
  exam: TrackExamMeta
  domains: ReadonlyArray<TrackDomain>
}

export type TrackRegistry = Readonly<Record<string, CertificationTrack>>

export interface DomainProgress {
  domainSlug: string
  weight: number
  availableSlugs: Array<string>
  missingSlugs: Array<string>
  solvedSlugs: Array<string>
  solved: number
  total: number
  percentage: number
}

export interface TrackProgress {
  solved: number
  total: number
  overallPercentage: number
  weightedReadiness: number
  domains: Array<DomainProgress>
  nextProblem: string | null
}

/**
 * Resolves the ordered, deduplicated list of problem slugs belonging to a set
 * of Series slugs. Keeps `SeriesList` as the single source of truth so Tracks
 * never duplicate problem slug lists.
 */
export function resolveDomainProblemSlugs(
  seriesSlugs: ReadonlyArray<string>,
  seriesList: ReadonlyArray<
    Pick<SeriesDefinition, "slug" | "sections">
  > = SeriesList,
): Array<string> {
  const bySlug = new Map(seriesList.map((series) => [series.slug, series]))
  const seen = new Set<string>()
  const result: Array<string> = []

  for (const seriesSlug of seriesSlugs) {
    const series = bySlug.get(seriesSlug)
    if (!series) continue
    for (const section of series.sections) {
      for (const problemSlug of section.problems) {
        if (!seen.has(problemSlug)) {
          seen.add(problemSlug)
          result.push(problemSlug)
        }
      }
    }
  }

  return result
}

export function defineTrackDomain(
  input: TrackDomainInput,
  seriesList: ReadonlyArray<
    Pick<SeriesDefinition, "slug" | "sections">
  > = SeriesList,
): TrackDomain {
  return {
    ...input,
    problemSlugs: resolveDomainProblemSlugs(input.seriesSlugs, seriesList),
  }
}

const LFCS_TRACK: CertificationTrack = {
  slug: "lfcs",
  code: "LFCS",
  title: "Linux Foundation Certified System Administrator",
  shortTitle: "LFCS Certification Track",
  provider: "Linux Foundation",
  description:
    "Hands-on preparation mapped directly to the five official LFCS exam domains and weights. Build practical muscle memory in real Linux sandboxes with live verification.",
  exam: {
    duration: "2 hours",
    format: "Performance-based (~17–20 tasks)",
    passingScore: 67,
    passingScoreLabel: "67% passing score",
    domainCountLabel: "5 official domains",
  },
  domains: [
    defineTrackDomain({
      slug: "essential-commands",
      name: "Essential Commands",
      weight: 20,
      description:
        "Navigate the filesystem, manipulate text streams, manage links and Git repositories, redirect I/O, and compose reliable Unix pipelines under time pressure.",
      keyConcepts: [
        {
          command: "find /path -type f -name '*.log' -mtime -7",
          summary: "Locate files by type, name, permissions, owner, or mtime.",
        },
        {
          command: "grep -rnE 'pattern' dir/",
          summary: "Search recursively with extended regular expressions.",
        },
        {
          command: "sed -i 's/old/new/g' file",
          summary: "Perform non-interactive stream edits and substitutions.",
        },
        {
          command: "awk -F: '{print $1, $3}' /etc/passwd",
          summary:
            "Extract columns, filter rows, and aggregate structured text.",
        },
        {
          command: "cmd >out.log 2>err.log && echo $?",
          summary: "Split stdout/stderr, chain commands, and check exit codes.",
        },
        {
          command: "tar -czf backup.tar.gz dir/ && tar -xzf backup.tar.gz",
          summary: "Create, inspect, and extract compressed tar archives.",
        },
      ],
      seriesSlugs: [
        "shell-basics",
        "file-management",
        "text-surgery",
        "linux-essential-tools",
      ],
      studyGuideSlug: "lfcs-guide-essential-commands",
    }),
    defineTrackDomain({
      slug: "users-and-groups",
      name: "Users & Groups",
      weight: 10,
      description:
        "Manage local accounts, password aging, privilege delegation, special permission bits (SGID/sticky), POSIX ACLs, and resource limits.",
      keyConcepts: [
        {
          command: "useradd -m -s /bin/bash -G devs alice",
          summary:
            "Create accounts with home dirs, shells, and supplementary groups.",
        },
        {
          command: "usermod -aG sudo alice && chage -M 90 alice",
          summary:
            "Append group memberships safely and enforce password aging policies.",
        },
        {
          command: "chmod 2770 /srv/shared && chmod +t /srv/drop",
          summary:
            "Apply SGID for inherited group ownership and sticky bit for delete protection.",
        },
        {
          command: "visudo -cf /etc/sudoers.d/ops",
          summary:
            "Grant least-privilege sudo rules in drop-in files and validate syntax.",
        },
        {
          command: "setfacl -m u:bob:rx,d:g:devs:rwx /srv/shared",
          summary:
            "Configure fine-grained and default POSIX ACLs; inspect with getfacl.",
        },
        {
          command: "/etc/security/limits.conf",
          summary:
            "Set per-user or per-group soft/hard limits (nofile, nproc, memlock).",
        },
      ],
      seriesSlugs: ["linux-users-and-permissions"],
      studyGuideSlug: "lfcs-guide-users-and-groups",
    }),
    defineTrackDomain({
      slug: "operations-and-deployment",
      name: "Operations & Deployment",
      weight: 25,
      description:
        "Inspect processes and signals, schedule jobs, recover broken daemons, analyze system and application logs, and manage services, kernels, and containers.",
      keyConcepts: [
        {
          command: "ps aux --sort=-%mem && kill -15 <pid>",
          summary:
            "Inspect running processes, send signals, and tune priority with nice/renice.",
        },
        {
          command: "crontab -e && /etc/cron.d/",
          summary:
            "Schedule recurring user and system cron jobs with clean paths.",
        },
        {
          command: "nginx -t && ss -tulpn",
          summary:
            "Validate service configurations before reload and verify listening sockets.",
        },
        {
          command: "systemctl status/restart <unit> && journalctl -u <unit>",
          summary:
            "Diagnose failed systemd units, timers, and structured service logs.",
        },
        {
          command: "sysctl -p /etc/sysctl.d/99-custom.conf",
          summary: "Inspect and persist kernel runtime parameters.",
        },
        {
          command: "zgrep / awk / sort on rotated logs",
          summary:
            "Triage 5xx spikes, latency anomalies, and compressed logrotate archives.",
        },
      ],
      seriesSlugs: ["linux-systemd-and-operations", "log-detective"],
      studyGuideSlug: "lfcs-guide-operations-and-deployment",
      stageNote:
        "100% LFCS syllabus coverage: combines Ubuntu container labs (processes, cron, logrotate, dpkg audits, env/profile, daemon recovery, and log forensics) with 14 live PID 1 systemd Firecracker VM labs covering systemd services, timers, cgroups, drop-ins, socket/path activation, persistent sysctl kernel tuning, persistent journald & custom targets, atd scheduling, and airgapped Podman containers, Containerfile builds, and systemd Quadlet units.",
    }),
    defineTrackDomain({
      slug: "networking",
      name: "Networking",
      weight: 25,
      description:
        "Troubleshoot interfaces, listening sockets, name resolution, SSH access, HTTP/reverse proxies, file sync, and host firewall rules.",
      keyConcepts: [
        {
          command: "ip -br addr && ip route",
          summary: "Inspect network interfaces, addresses, and routing tables.",
        },
        {
          command: "ss -tulpn",
          summary:
            "List listening TCP/UDP sockets and identify port conflicts by PID.",
        },
        {
          command: "/etc/hosts && dig +short example.com",
          summary:
            "Verify static host mappings, resolver config, and DNS records.",
        },
        {
          command: "sshd -t && ssh-keygen -t ed25519",
          summary:
            "Harden OpenSSH daemon config, manage authorized keys, and forward ports.",
        },
        {
          command: "curl -svI -H 'Host: app.local' http://127.0.0.1/",
          summary:
            "Debug HTTP status codes, headers, retries, and nginx reverse proxies.",
        },
        {
          command: "rsync -avz /src/ user@host:/dst/ && ufw status",
          summary:
            "Sync files reliably over SSH and enforce host firewall rules (ufw/nftables).",
        },
      ],
      seriesSlugs: ["linux-networking-and-firewalls", "talking-to-servers"],
      studyGuideSlug: "lfcs-guide-networking",
      stageNote:
        "100% LFCS syllabus coverage: combines Ubuntu container and HTTP labs (curl diagnostics, reverse proxies, TLS, local sockets, DNS/hosts, rsync, and OpenSSH hardening) with 6 live zero-TAP Firecracker VM labs covering UFW host firewalls, persistent nftables rulesets, IPv4 routing & MASQUERADE NAT, live Netplan + systemd-networkd apply, live tcpdump/ss packet triage, and Chrony/timedatectl time sync.",
    }),
    defineTrackDomain({
      slug: "storage",
      name: "Storage",
      weight: 20,
      description:
        "Diagnose disk and inode exhaustion, track deleted-but-open files, manage archives and backups, and configure partitions, filesystems, mounts, and LVM.",
      keyConcepts: [
        {
          command: "df -h && df -i",
          summary:
            "Check mounted filesystem capacity alongside inode consumption.",
        },
        {
          command: "du -sh * | sort -h",
          summary:
            "Identify the largest directories and files consuming disk space.",
        },
        {
          command: "lsof +L1",
          summary:
            "Find unlinked files still held open by running processes reclaiming disk.",
        },
        {
          command: "blkid && /etc/fstab (mount -a)",
          summary:
            "Configure persistent UUID-based mounts and verify fstab syntax safely.",
        },
        {
          command: "tar / gzip / checksum deduplication",
          summary: "Unpack archives, clean stale files, and verify integrity.",
        },
        {
          command: "pvcreate / vgcreate / lvcreate / lvextend -r",
          summary:
            "Provision and resize LVM logical volumes and swap spaces online.",
        },
      ],
      seriesSlugs: ["linux-storage-and-lvm", "archive-janitor"],
      studyGuideSlug: "lfcs-guide-storage",
      stageNote:
        "100% LFCS syllabus coverage: combines archive hygiene and Ubuntu container labs (inode exhaustion triage, lsof +L1 recovery, and GNU tar incremental backups) with 8 live Firecracker VM labs featuring real virtio block devices for GPT partitioning, ext4 & XFS online growth, LVM provisioning/extension/snapshots, swap tiers, e2fsck/fstab repair, and hardened read-only bind mounts.",
    }),
  ],
}

const CKAD_TRACK: CertificationTrack = {
  slug: "ckad",
  code: "CKAD",
  title: "Certified Kubernetes Application Developer",
  shortTitle: "CKAD Certification Track",
  provider: "CNCF / Linux Foundation",
  description:
    "Hands-on Kubernetes preparation mapped directly to the five official CKAD exam domains and weights. Practice real kubectl, Helm, RBAC, probes, and NetworkPolicies inside 100% airgapped single-node k3s Firecracker microVMs.",
  exam: {
    duration: "2 hours",
    format: "Performance-based (~15–20 tasks)",
    passingScore: 66,
    passingScoreLabel: "66% passing score",
    domainCountLabel: "5 official domains",
  },
  domains: [
    defineTrackDomain({
      slug: "application-design-and-build",
      name: "Application Design & Build",
      weight: 20,
      description:
        "Design multi-container Pods with init containers, sidecars, shared emptyDir volumes, PersistentVolumeClaims, and scheduled CronJob batch workloads.",
      keyConcepts: [
        {
          command:
            "kubectl run web --image=nginx:1.27-alpine --dry-run=client -o yaml",
          summary: "Generate clean Pod YAML skeletons quickly before editing.",
        },
        {
          command: "initContainers + shared emptyDir volume",
          summary: "Prepare files before main and sidecar containers start.",
        },
        {
          command:
            "kubectl create job test --from=cronjob/nightly-backup -n backups",
          summary:
            "Trigger an immediate one-off Job from a CronJob to verify it live.",
        },
        {
          command: "kubectl get pvc,pv,storageclass -A",
          summary:
            "Inspect PersistentVolumeClaim binding and default local-path StorageClass.",
        },
        {
          command: "kubectl explain cronjob.spec.jobTemplate.spec",
          summary:
            "Look up exact nested API field names offline without memorization.",
        },
      ],
      seriesSlugs: ["k8s-workloads-and-storage"],
      studyGuideSlug: "ckad-guide-design-and-build",
      stageNote:
        "Live airgapped k3s Firecracker VM labs with real kubelet scheduling, shared emptyDir mounts, local-path StorageClass PVC binding, and manual CronJob execution.",
    }),
    defineTrackDomain({
      slug: "application-deployment",
      name: "Application Deployment",
      weight: 20,
      description:
        "Manage zero-downtime RollingUpdate Deployments, inspect rollout history, execute instant rollbacks, and install or upgrade offline Helm chart releases.",
      keyConcepts: [
        {
          command: "kubectl rollout status deploy/storefront -n release",
          summary:
            "Watch live Deployment rollout progress and catch stalled revisions.",
        },
        {
          command:
            "kubectl rollout history deploy/storefront -n release --revision=1",
          summary:
            "Inspect recorded ReplicaSet revisions before deciding to roll back.",
        },
        {
          command: "kubectl rollout undo deploy/storefront -n release",
          summary:
            "Revert a broken Deployment immediately while preserving strategy.",
        },
        {
          command:
            "helm upgrade --install checkout /opt/charts/web-app -n shop --create-namespace",
          summary:
            "Deploy or upgrade an offline Helm chart idempotently with --set overrides.",
        },
        {
          command:
            "helm status checkout -n shop && helm get values checkout -n shop --all",
          summary: "Verify Helm release state and effective computed values.",
        },
      ],
      seriesSlugs: ["k8s-deployments-and-packaging"],
      studyGuideSlug: "ckad-guide-deployment",
      stageNote:
        "Live airgapped k3s Firecracker VM labs featuring real RollingUpdate maxSurge/maxUnavailable surge behavior and offline Helm v4 chart installs & upgrades.",
    }),
    defineTrackDomain({
      slug: "application-observability",
      name: "Observability & Maintenance",
      weight: 15,
      description:
        "Diagnose CrashLoopBackOff workloads using kubectl describe events and multi-container logs, repair liveness/readiness probes, and add startup probes.",
      keyConcepts: [
        {
          command: "kubectl describe pod -n observability -l app=health-api",
          summary:
            "Read kubelet probe failure events, exit codes, and container state.",
        },
        {
          command: "kubectl logs -n triage -l app=order-processor -c worker",
          summary:
            "Target a specific container's logs inside a multi-container Pod.",
        },
        {
          command: "kubectl logs -n <ns> <pod> -c <ctr> --previous",
          summary:
            "Inspect logs from the previous crashed instance during CrashLoopBackOff.",
        },
        {
          command: "startupProbe / readinessProbe / livenessProbe",
          summary:
            "Separate initial boot protection, Service traffic gating, and deadlock restarts.",
        },
        {
          command: "kubectl rollout restart deploy/order-processor -n triage",
          summary:
            "Roll Pods cleanly after editing ConfigMaps consumed via envFrom.",
        },
      ],
      seriesSlugs: ["k8s-observability-and-debugging"],
      studyGuideSlug: "ckad-guide-observability",
      stageNote:
        "Live airgapped k3s Firecracker VM labs with real kubelet probe execution, container restarts, and multi-container log triage.",
    }),
    defineTrackDomain({
      slug: "application-environment-config-security",
      name: "Environment, Config & Security",
      weight: 25,
      description:
        "Decouple configuration via ConfigMaps and Secrets, mount read-only 0400 Secret volumes, enforce least-privilege RBAC, and harden Pod securityContexts.",
      keyConcepts: [
        {
          command:
            "kubectl create cm app-config --from-literal=APP_ENV=production",
          summary: "Create ConfigMaps imperatively and inject via envFrom.",
        },
        {
          command: "secret.defaultMode: 0400 + volumeMounts[].readOnly: true",
          summary:
            "Mount credentials as owner-read-only files instead of environment dumps.",
        },
        {
          command:
            "kubectl create role pod-reader --verb=get,list,watch --resource=pods,configmaps",
          summary:
            "Author least-privilege namespace-scoped Roles and RoleBindings.",
        },
        {
          command:
            "kubectl auth can-i get secrets -n audit --as=system:serviceaccount:audit:auditor-sa",
          summary:
            "Verify both positive and negative RBAC permissions via impersonation.",
        },
        {
          command:
            "runAsNonRoot + runAsUser: 1000 + readOnlyRootFilesystem + drop: [ALL]",
          summary:
            "Harden container securityContext against privilege escalation and writes.",
        },
      ],
      seriesSlugs: ["k8s-config-and-security"],
      studyGuideSlug: "ckad-guide-config-and-security",
      stageNote:
        "Live airgapped k3s Firecracker VM labs verifying real Kubernetes RBAC authorization, live container UID/filesystem enforcement, and 0400 Secret mounts.",
    }),
    defineTrackDomain({
      slug: "services-and-networking",
      name: "Services & Networking",
      weight: 20,
      description:
        "Troubleshoot ClusterIP and NodePort Service selectors, targetPorts, and Endpoints, and enforce zero-trust pod ingress with live kube-router NetworkPolicies.",
      keyConcepts: [
        {
          command:
            "kubectl get pods --show-labels && kubectl get svc,endpoints",
          summary:
            "Compare Pod labels against Service selectors and live Endpoint subsets.",
        },
        {
          command: "kubectl patch svc catalog-svc --type='json' -p='[...]'",
          summary:
            "Replace misspelled Service selectors cleanly without leaving stale keys.",
        },
        {
          command: "NetworkPolicy podSelector: {} + policyTypes: [Ingress]",
          summary: "Enforce namespace-wide default-deny ingress isolation.",
        },
        {
          command: "ingress[].from[].podSelector + ports[TCP/80]",
          summary:
            "Allow strictly authorized caller pods on explicit protocols and ports.",
        },
        {
          command:
            "kubectl exec -n payments api -- wget -T 3 -qO- http://db-svc/",
          summary:
            "Prove allowed and blocked data-plane traffic live across pods.",
        },
      ],
      seriesSlugs: ["k8s-services-and-networking"],
      studyGuideSlug: "ckad-guide-services-and-networking",
      stageNote:
        "Live airgapped k3s Firecracker VM labs with real kube-proxy ClusterIP/NodePort forwarding and live kernel-enforced kube-router NetworkPolicy isolation.",
    }),
  ],
}

export const TRACK_REGISTRY: TrackRegistry = {
  lfcs: LFCS_TRACK,
  ckad: CKAD_TRACK,
}

export function getAllTracks(): Array<CertificationTrack> {
  return Object.values(TRACK_REGISTRY)
}

export function getTrackBySlug(slug: string): CertificationTrack | undefined {
  return TRACK_REGISTRY[slug]
}

/**
 * Returns ALL certification tracks that compose the given Series slug in at
 * least one domain (many-to-many `Series ↔ Tracks` lookup).
 */
export function getTracksForSeries(
  seriesSlug: string,
  tracks: ReadonlyArray<CertificationTrack> = getAllTracks(),
): Array<CertificationTrack> {
  const normalized = seriesSlug.trim()
  if (!normalized) return []
  return tracks.filter((track) =>
    track.domains.some((domain) => domain.seriesSlugs.includes(normalized)),
  )
}

/**
 * Returns ALL certification tracks that include the given Problem slug in at
 * least one domain (many-to-many `Problem ↔ Tracks` lookup).
 */
export function getTracksForProblem(
  problemSlug: string,
  tracks: ReadonlyArray<CertificationTrack> = getAllTracks(),
): Array<CertificationTrack> {
  const normalized = problemSlug.trim()
  if (!normalized) return []
  return tracks.filter((track) =>
    track.domains.some((domain) => domain.problemSlugs.includes(normalized)),
  )
}

/**
 * Returns the ordered, deduplicated list of Series slugs composed into the
 * specified Track across all of its domains.
 */
export function getSeriesForTrack(
  trackSlug: string,
  tracks: ReadonlyArray<CertificationTrack> = getAllTracks(),
): Array<string> {
  const normalized = trackSlug.trim()
  if (!normalized) return []
  const track = tracks.find((item) => item.slug === normalized)
  if (!track) return []

  const seen = new Set<string>()
  const result: Array<string> = []
  for (const domain of track.domains) {
    for (const seriesSlug of domain.seriesSlugs) {
      if (!seen.has(seriesSlug)) {
        seen.add(seriesSlug)
        result.push(seriesSlug)
      }
    }
  }
  return result
}

export function computeTrackProgress(
  track: CertificationTrack,
  availableProblems: Iterable<string>,
  solvedSlugs: Iterable<string>,
): TrackProgress {
  const availableSet = new Set(availableProblems)
  const solvedSet = new Set(solvedSlugs)

  const uniqueAvailable = new Set<string>()
  const uniqueSolved = new Set<string>()
  let nextProblem: string | null = null
  let weightedSum = 0

  const domains: Array<DomainProgress> = track.domains.map((domain) => {
    const dedupedDomainSlugs = Array.from(new Set(domain.problemSlugs))
    const availableSlugs = dedupedDomainSlugs.filter((slug) =>
      availableSet.has(slug),
    )
    const missingSlugs = dedupedDomainSlugs.filter(
      (slug) => !availableSet.has(slug),
    )
    const domainSolvedSlugs = availableSlugs.filter((slug) =>
      solvedSet.has(slug),
    )

    const solved = domainSolvedSlugs.length
    const total = availableSlugs.length
    const percentage = total === 0 ? 0 : Math.round((solved / total) * 100)

    if (total > 0) {
      weightedSum += domain.weight * (solved / total)
    }

    for (const slug of availableSlugs) {
      uniqueAvailable.add(slug)
      if (solvedSet.has(slug)) {
        uniqueSolved.add(slug)
      } else if (nextProblem === null) {
        nextProblem = slug
      }
    }

    return {
      domainSlug: domain.slug,
      weight: domain.weight,
      availableSlugs,
      missingSlugs,
      solvedSlugs: domainSolvedSlugs,
      solved,
      total,
      percentage,
    }
  })

  const total = uniqueAvailable.size
  const solved = uniqueSolved.size
  const overallPercentage = total === 0 ? 0 : Math.round((solved / total) * 100)
  const weightedReadiness = Math.round(weightedSum)

  return {
    solved,
    total,
    overallPercentage,
    weightedReadiness,
    domains,
    nextProblem,
  }
}
