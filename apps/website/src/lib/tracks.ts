export interface TrackConcept {
  command: string
  summary: string
}

export interface TrackDomain {
  slug: string
  name: string
  /** Official exam weight percentage (domains within a track sum to 100). */
  weight: number
  description: string
  /** Concise quick study notes / key commands for this domain. */
  keyConcepts: ReadonlyArray<TrackConcept>
  /** Ordered problem slugs mapped to this domain (resolved gracefully against available problems). */
  problemSlugs: ReadonlyArray<string>
  /** Optional wiki study guide slug (rendered at `/wiki/<studyGuideSlug>`). */
  studyGuideSlug?: string
  /** Honest note on Stage A container coverage vs. upcoming Stage B VM labs. */
  stageNote?: string
  /** Subtle indicator when additional Stage A labs are still being added to the domain. */
  growingNote?: string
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
    {
      slug: "essential-commands",
      name: "Essential Commands",
      weight: 20,
      description:
        "Navigate the filesystem, manipulate text streams, manage archives, redirect I/O, and compose reliable Unix pipelines under time pressure.",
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
      problemSlugs: [
        "say-hello",
        "cat-out-loud",
        "shhh-errors",
        "exit-stage-left",
        "find-that-file",
        "show-hidden-files",
        "grep-version",
        "grep-version-2",
        "backup-before-you-wreck",
        "sort-by-extension",
        "unwrap-the-present",
        "redact-the-ex",
        "top-of-the-pops",
        "penny-pincher",
        "lfcs-hard-and-soft-links",
        "lfcs-find-exec-triage",
        "lfcs-vim-config-surgery",
        "lfcs-git-branch-and-merge-fix",
        "lfcs-git-stash-and-cherry-pick",
        "lfcs-tar-preserve-acls-and-perms",
        "lfcs-inode-and-stat-forensics",
        "lfcs-shell-script-health-monitor",
      ],
      studyGuideSlug: "lfcs-guide-essential-commands",
    },
    {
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
      problemSlugs: [
        "lfcs-user-lifecycle-and-aging",
        "lfcs-lock-and-offboard-user",
        "lfcs-custom-user-skeleton",
        "lfcs-sticky-bit-dropzone",
        "lfcs-team-shared-directory",
        "lfcs-scoped-sudoers-policy",
        "lfcs-posix-acl-audit-fix",
        "lfcs-umask-and-default-perms",
        "lfcs-pam-resource-limits",
        "lfcs-fix-broken-passwd-permissions",
      ],
      studyGuideSlug: "lfcs-guide-users-and-groups",
    },
    {
      slug: "operations-and-deployment",
      name: "Operations & Deployment",
      weight: 25,
      description:
        "Inspect processes and signals, schedule jobs, recover broken daemons, analyze system and application logs, and manage services and kernels.",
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
      problemSlugs: [
        "lfcs-fix-broken-nginx",
        "lfcs-process-signals-and-nice",
        "lfcs-cron-backup-schedule",
        "lfcs-systemd-service-unit",
        "lfcs-systemd-timer-unit",
        "lfcs-logrotate-policy",
        "lfcs-dpkg-package-audit",
        "lfcs-env-and-profile-setup",
        "lfcs-fix-broken-cron-job",
        "lfcs-syslog-incident-triage",
        "lfcs-service-daemon-recovery",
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
        "filter-logs",
        "five-hundred-reasons",
        "rush-hour",
        "rotated-and-zipped",
      ],
      studyGuideSlug: "lfcs-guide-operations-and-deployment",
      stageNote:
        "100% LFCS syllabus coverage: combines Ubuntu container labs (processes, cron, unit authoring, logrotate, dpkg audits, env/profile, daemon recovery, and syslog triage) with 14 live PID 1 systemd Firecracker VM labs covering systemd services, timers, cgroups, drop-ins, socket/path activation, persistent sysctl kernel tuning, persistent journald & custom targets, atd scheduling, and airgapped Podman containers, Containerfile builds, and systemd Quadlet units.",
    },
    {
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
      problemSlugs: [
        "lfcs-fix-broken-nginx",
        "lfcs-etc-hosts-and-nsswitch",
        "lfcs-sshd-hardening",
        "lfcs-ssh-keys-and-client-config",
        "lfcs-ss-port-conflict-fix",
        "lfcs-nginx-reverse-proxy",
        "lfcs-nginx-tls-self-signed",
        "lfcs-netplan-static-config",
        "lfcs-rsync-mirror-and-exclude",
        "lfcs-http-socket-troubleshoot",
        "lfcs-pcap-traffic-forensics",
        "lfcs-ufw-host-firewall",
        "lfcs-nftables-ruleset-persistence",
        "lfcs-ip-routing-and-netns-nat",
        "lfcs-netplan-live-apply",
        "lfcs-live-tcpdump-and-ss-triage",
        "lfcs-chrony-and-timedatectl",
        "get-it-curl",
        "pulse-check",
        "header-whisperer",
        "status-report",
        "try-try-again",
      ],
      studyGuideSlug: "lfcs-guide-networking",
      stageNote:
        "100% LFCS syllabus coverage: combines Ubuntu container labs (HTTP diagnostics, reverse proxies, TLS, local sockets, DNS/hosts, rsync, and OpenSSH hardening) with 6 live zero-TAP Firecracker VM labs covering UFW host firewalls, persistent nftables rulesets, IPv4 routing & MASQUERADE NAT, live Netplan + systemd-networkd apply, live tcpdump/ss packet triage, and Chrony/timedatectl time sync.",
    },
    {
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
          summary:
            "Unpack nested archives, clean stale files, and verify integrity.",
        },
        {
          command: "pvcreate / vgcreate / lvcreate / lvextend -r",
          summary:
            "Provision and resize LVM logical volumes and swap spaces online.",
        },
      ],
      problemSlugs: [
        "disk-hog",
        "the-heavyweight",
        "ghost-files",
        "double-trouble",
        "matryoshka",
        "lfcs-inode-exhaustion-triage",
        "lfcs-lsof-deleted-open-files",
        "lfcs-fstab-authoring",
        "lfcs-incremental-tar-backup",
        "lfcs-sparse-and-swap-prep",
        "lfcs-partition-ext4-fstab",
        "lfcs-xfs-mount-options-grow",
        "lfcs-lvm-provision-stack",
        "lfcs-lvm-online-extend",
        "lfcs-lvm-snapshot-backup",
        "lfcs-swap-partition-and-file",
        "lfcs-fstab-and-ext4-repair",
        "lfcs-bind-mount-and-mount-options",
      ],
      studyGuideSlug: "lfcs-guide-storage",
      stageNote:
        "100% LFCS syllabus coverage: combines Ubuntu container labs (inode exhaustion triage, lsof +L1 recovery, /etc/fstab authoring, GNU tar incremental backups, and sparse/swap prep) with 8 live Firecracker VM labs featuring real virtio block devices for GPT partitioning, ext4 & XFS online growth, LVM provisioning/extension/snapshots, swap tiers, e2fsck/fstab repair, and hardened read-only bind mounts.",
    },
  ],
}

export const LFCS_STAGE_B_VM_SLUGS: ReadonlySet<string> = new Set([
  // Stage B1 — Real PID 1 systemd operations (#142–#149)
  "systemd-broken-service",
  "systemd-timer-log-rotator",
  "systemd-dropin-override-triage",
  "systemd-socket-activation",
  "systemd-resource-cgroup-limits",
  "systemd-dependency-ordering-boot",
  "systemd-template-multi-instance",
  "systemd-path-unit-watcher",
  // Stage B2 — LFCS Storage KVM labs (#150–#157)
  "lfcs-partition-ext4-fstab",
  "lfcs-xfs-mount-options-grow",
  "lfcs-lvm-provision-stack",
  "lfcs-lvm-online-extend",
  "lfcs-lvm-snapshot-backup",
  "lfcs-swap-partition-and-file",
  "lfcs-fstab-and-ext4-repair",
  "lfcs-bind-mount-and-mount-options",
  // Stage B3 — LFCS Networking KVM labs (#158–#163)
  "lfcs-ufw-host-firewall",
  "lfcs-nftables-ruleset-persistence",
  "lfcs-ip-routing-and-netns-nat",
  "lfcs-netplan-live-apply",
  "lfcs-live-tcpdump-and-ss-triage",
  "lfcs-chrony-and-timedatectl",
  // Stage B4 — LFCS Operations & Deployment KVM labs (#164–#169)
  "lfcs-sysctl-kernel-tuning",
  "lfcs-journald-persist-and-targets",
  "lfcs-at-and-batch-scheduling",
  "lfcs-podman-container-lifecycle",
  "lfcs-podman-build-containerfile",
  "lfcs-podman-systemd-quadlet",
])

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
    {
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
      problemSlugs: ["ckad-init-sidecar-pod", "ckad-cronjob-and-pvc-backup"],
      studyGuideSlug: "ckad-guide-design-and-build",
      stageNote:
        "Live airgapped k3s Firecracker VM labs with real kubelet scheduling, shared emptyDir mounts, local-path StorageClass PVC binding, and manual CronJob execution.",
    },
    {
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
      problemSlugs: [
        "ckad-deployment-rollout-rollback",
        "ckad-helm-chart-upgrade-rollback",
      ],
      studyGuideSlug: "ckad-guide-deployment",
      stageNote:
        "Live airgapped k3s Firecracker VM labs featuring real RollingUpdate maxSurge/maxUnavailable surge behavior and offline Helm v4 chart installs & upgrades.",
    },
    {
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
      problemSlugs: [
        "ckad-probes-and-crashloop-triage",
        "ckad-multi-container-logs-and-debug",
      ],
      studyGuideSlug: "ckad-guide-observability",
      stageNote:
        "Live airgapped k3s Firecracker VM labs with real kubelet probe execution, container restarts, and multi-container log triage.",
    },
    {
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
      problemSlugs: [
        "ckad-configmap-secret-projected-vol",
        "ckad-rbac-and-security-context",
      ],
      studyGuideSlug: "ckad-guide-config-and-security",
      stageNote:
        "Live airgapped k3s Firecracker VM labs verifying real Kubernetes RBAC authorization, live container UID/filesystem enforcement, and 0400 Secret mounts.",
    },
    {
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
      problemSlugs: [
        "ckad-service-selector-endpoints-fix",
        "ckad-networkpolicy-zero-trust",
      ],
      studyGuideSlug: "ckad-guide-services-and-networking",
      stageNote:
        "Live airgapped k3s Firecracker VM labs with real kube-proxy ClusterIP/NodePort forwarding and live kernel-enforced kube-router NetworkPolicy isolation.",
    },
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
