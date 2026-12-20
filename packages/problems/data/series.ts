export const SeriesList: Array<{
  slug: string
  name: string
  image: string
  description: string
  sections: Array<{
    title: string
    description: string
    problems: Array<string>
  }>
}> = [
  // ── Shell & CLI (8 series · 70 labs) ─────────────────────────────────────
  {
    slug: "shell-basics",
    name: "Shell Basics",
    description:
      "Before you wrangle logs and bully APIs, learn to speak fluent shell: where output goes, how variables behave, and how to make decisions.",
    image: "",
    sections: [
      {
        title: "First Steps & Output",
        description:
          "Print text to the terminal with `echo` and direct command output cleanly into files.",
        problems: ["say-hello", "dear-diary"],
      },
      {
        title: "Streams & Chaining",
        description:
          "Split stdout and stderr cleanly, and chain commands with `&&`, `||`, and `;` so every step has a fallback.",
        problems: ["two-buckets", "coffee-or-takeout"],
      },
      {
        title: "Variables & Quoting",
        description:
          "Load variables from files, survive filenames full of spaces, and stop the shell from eating your dollar signs.",
        problems: ["mission-briefing", "spaces-are-evil", "literally-dollars"],
      },
      {
        title: "Decisions & Loops",
        description:
          "Exit codes, `if`, `case`, and `for`: teach your scripts to make choices and repeat tasks cleanly.",
        problems: ["exit-stage-left", "traffic-light", "thirty-days-of-files"],
      },
    ],
  },
  {
    slug: "file-management",
    name: "File Management",
    description:
      "Locate, move, clean up, back up, and organize directory trees without leaving the terminal.",
    image: "",
    sections: [
      {
        title: "Locating Files",
        description:
          "When locating files across nested trees, `find` and `ls` are your best friends.",
        problems: ["find-that-file", "show-hidden-files", "count-files"],
      },
      {
        title: "Moving & Removing",
        description:
          "Move files in bulk, clear matched clutter safely, and refactor file extensions across directories.",
        problems: [
          "move-that-file",
          "bulk-move",
          "nuke-all-matches",
          "mdx-no-more",
        ],
      },
      {
        title: "Copying & Organizing",
        description:
          "Back things up before you wreck them, sort files by extension, and flatten deeply nested trees.",
        problems: [
          "backup-before-you-wreck",
          "sort-by-extension",
          "flatten-the-folders",
        ],
      },
    ],
  },
  {
    slug: "text-surgery",
    name: "Text Surgery",
    description:
      "Scalpels out. Slice, stitch, sort, rank, and crunch text with the classic Unix tools: `wc`, `tr`, `cut`, `sort`, `uniq`, `sed`, and `awk`.",
    image: "",
    sections: [
      {
        title: "Counting & Slicing",
        description:
          "Count lines, transform case, and pick out the exact lines and columns you need.",
        problems: [
          "count-lines",
          "shout-it-out",
          "line-forty-two",
          "crew-manifest",
        ],
      },
      {
        title: "Ranking & Frequency",
        description:
          "Combine `sort` and `uniq` to surface the most frequent entries with deterministic tie-breaking.",
        problems: ["top-of-the-pops"],
      },
      {
        title: "Search & Replace",
        description:
          "`sed` and friends: transform text streams in place without ever opening an interactive editor.",
        problems: ["redact-the-ex", "between-the-lines", "does-it-spark-joy"],
      },
      {
        title: "Number Crunching",
        description:
          "`awk` aggregates columns and computes totals straight from the command line.",
        problems: ["penny-pincher"],
      },
    ],
  },
  {
    slug: "data-wrangling",
    name: "Data Wrangling",
    description:
      "Extract patterns with `grep`, reshape nested JSON with `jq`, and join or convert CSV, `.env`, and INI files from the shell.",
    image: "",
    sections: [
      {
        title: "Regex & Pattern Extraction",
        description:
          "Extract structured patterns like email addresses and semantic versions using `grep` and regular expressions.",
        problems: ["grep-mail", "grep-version"],
      },
      {
        title: "JSON Gymnastics",
        description:
          "Filter, merge, group, flatten, and reshape JSON payloads with `jq`.",
        problems: [
          "filter-logs",
          "combine-json",
          "group-chat",
          "json-to-csv",
          "buried-treasure",
        ],
      },
      {
        title: "CSV & Config Files",
        description:
          "Tame quoted CSV fields, relational joins, `.env` files, and INI sections without opening a spreadsheet.",
        problems: [
          "csv-to-json-2",
          "join-the-party",
          "comma-chaos",
          "env-to-json",
          "ini-detective",
        ],
      },
    ],
  },
  {
    slug: "log-detective",
    name: "Log Detective",
    description:
      "Your web app went viral and the access logs are piling up. Count visitors, hunt down 5xx spikes, read rotated archives, and unmask bots using Unix pipes.",
    image: "",
    sections: [
      {
        title: "Counting Heads",
        description:
          "Every investigation starts with the facts: who knocked, what status codes they got, and when traffic peaked.",
        problems: ["who-knocked", "status-report", "rush-hour"],
      },
      {
        title: "Hunting Errors",
        description:
          "Something is broken, something is slow, and something crashed at 3 a.m. Follow the clues across live and rotated logs.",
        problems: [
          "five-hundred-reasons",
          "snail-mail",
          "crime-scene",
          "rotated-and-zipped",
        ],
      },
      {
        title: "Catching Bots",
        description:
          "Separate scrapers and automated probes from real traffic by combining frequency and behavior signals.",
        problems: ["bot-hunter"],
      },
    ],
  },
  {
    slug: "talking-to-servers",
    name: "Talking to Servers",
    description:
      "Work directly with HTTP APIs using `curl`: inspect status codes and headers, authenticate with tokens and cookies, mutate resources, paginate, and retry.",
    image: "",
    sections: [
      {
        title: "Reading the Room",
        description:
          "Fetch JSON endpoints, check HTTP status codes, inspect headers, and query search parameters.",
        problems: [
          "get-it-curl",
          "pulse-check",
          "header-whisperer",
          "search-party",
        ],
      },
      {
        title: "Getting In",
        description:
          "Authenticate API calls with bearer tokens, basic auth credentials, and session cookies.",
        problems: ["post-with-token", "grandpas-vault", "cookie-monster"],
      },
      {
        title: "Making Changes",
        description:
          "`PUT` and `DELETE`: update server state cleanly and verify destructive mutations.",
        problems: ["fix-the-typo", "delete-the-evidence"],
      },
      {
        title: "Persistence",
        description:
          "Servers paginate and occasionally return transient errors. Keep fetching until you have every record.",
        problems: ["page-turner", "try-try-again"],
      },
    ],
  },
  {
    slug: "archive-janitor",
    name: "Archive Janitor",
    description:
      "Tarballs, zips, empty files, duplicate blobs, and disk hogs. Keep server storage clean with `tar`, `zip`, `find`, `du`, and checksums.",
    image: "",
    sections: [
      {
        title: "Unpacking Archives",
        description:
          "Inspect and extract `.tar.gz` and `.zip` archives cleanly without spilling files across the filesystem.",
        problems: ["unwrap-the-present", "zip-peek"],
      },
      {
        title: "Cleaning House",
        description:
          "Track down large files, empty ghosts, duplicate hashes, and runaway directories eating disk space.",
        problems: [
          "the-heavyweight",
          "ghost-files",
          "double-trouble",
          "disk-hog",
        ],
      },
    ],
  },
  {
    slug: "secrets-and-integrity",
    name: "Secrets & Integrity",
    description:
      "Decode base64 and hex payloads, inspect opaque binaries with `strings`, and verify file checksums to detect tampering.",
    image: "",
    sections: [
      {
        title: "Encodings",
        description:
          "Decode base64 and hexadecimal strings cleanly from the terminal.",
        problems: ["base64-postcard", "hex-marks-the-spot"],
      },
      {
        title: "Inspection & Checksums",
        description:
          "Extract embedded strings from binaries and validate cryptographic checksums before trusting downloads.",
        problems: ["strings-attached", "trust-but-verify"],
      },
    ],
  },

  // ── Linux Systems & SRE (6 series · 75 labs) ─────────────────────────────
  {
    slug: "linux-essential-tools",
    name: "Linux Essential Tools",
    description:
      "Master core Linux administration workflows in Ubuntu 24.04 sandboxes: hard and symbolic links, `find -exec`, config surgery, Git recovery, ACL-preserving tar backups, inode forensics, and Bash monitoring.",
    image: "",
    sections: [
      {
        title: "Files, Links & Metadata",
        description:
          "Work with hard and symbolic links, batched `find -exec` triage, inode inspection, and ACL-preserving `tar` backups.",
        problems: [
          "lfcs-hard-and-soft-links",
          "lfcs-find-exec-triage",
          "lfcs-inode-and-stat-forensics",
          "lfcs-tar-preserve-acls-and-perms",
        ],
      },
      {
        title: "Config Surgery, Git & Scripting",
        description:
          "Edit structured configs safely, resolve Git merge conflicts and cherry-picks, and write resilient Bash health monitors.",
        problems: [
          "lfcs-vim-config-surgery",
          "lfcs-git-branch-and-merge-fix",
          "lfcs-git-stash-and-cherry-pick",
          "lfcs-shell-script-health-monitor",
        ],
      },
    ],
  },
  {
    slug: "linux-users-and-permissions",
    name: "Linux Users & Permissions",
    description:
      "Manage local accounts, password aging, offboarding, `/etc/skel` templates, SGID and sticky bits, scoped `sudoers` rules, POSIX ACLs, `umask`, PAM limits, and account security recovery.",
    image: "",
    sections: [
      {
        title: "Account Lifecycle & Templates",
        description:
          "Provision users with password aging, lock and offboard accounts safely, and customize `/etc/skel` defaults.",
        problems: [
          "lfcs-user-lifecycle-and-aging",
          "lfcs-lock-and-offboard-user",
          "lfcs-custom-user-skeleton",
        ],
      },
      {
        title: "Permissions, ACLs & Sudoers",
        description:
          "Configure shared directories with SGID and sticky bits, enforce least-privilege `sudoers`, audit POSIX ACLs, and set system `umask`.",
        problems: [
          "lfcs-sticky-bit-dropzone",
          "lfcs-team-shared-directory",
          "lfcs-scoped-sudoers-policy",
          "lfcs-posix-acl-audit-fix",
          "lfcs-umask-and-default-perms",
        ],
      },
      {
        title: "PAM Limits & Security Recovery",
        description:
          "Enforce PAM resource limits under `/etc/security/limits.d` and repair broken system account and orphaned file permissions.",
        problems: [
          "lfcs-pam-resource-limits",
          "lfcs-fix-broken-passwd-permissions",
        ],
      },
    ],
  },
  {
    slug: "linux-systemd-and-operations",
    name: "Linux Systemd & Operations",
    description:
      "Manage processes, cron schedules, logrotate, dpkg packages, real PID 1 `systemd` services, timers, cgroup v2 limits, socket/path activation, `sysctl` kernel tuning, persistent `journald`, `atd`, and airgapped Podman + Quadlet units.",
    image: "",
    sections: [
      {
        title: "Processes, Cron & Host Operations",
        description:
          "Manage process signals and priorities, schedule and repair cron jobs, configure logrotate, audit dpkg packages, set login profiles, and triage system logs.",
        problems: [
          "lfcs-process-signals-and-nice",
          "lfcs-cron-backup-schedule",
          "lfcs-logrotate-policy",
          "lfcs-dpkg-package-audit",
          "lfcs-env-and-profile-setup",
          "lfcs-fix-broken-cron-job",
          "lfcs-syslog-incident-triage",
          "lfcs-service-daemon-recovery",
        ],
      },
      {
        title: "PID 1 Systemd Services & Timers",
        description:
          "Operate real systemd services, calendar timers, cgroup v2 resource confinement, and drop-in overrides inside live Ubuntu 24.04 Firecracker microVMs.",
        problems: [
          "systemd-broken-service",
          "systemd-timer-log-rotator",
          "systemd-resource-cgroup-limits",
          "systemd-dropin-override-triage",
        ],
      },
      {
        title: "Systemd Activation & Fleet Patterns",
        description:
          "Configure on-demand socket activation, multi-service `Type=notify` readiness ordering, parameterized `@.service` templates, and automatic path-unit reload watchers.",
        problems: [
          "systemd-socket-activation",
          "systemd-dependency-ordering-boot",
          "systemd-template-multi-instance",
          "systemd-path-unit-watcher",
        ],
      },
      {
        title: "Kernel Tuning, Scheduling & Podman",
        description:
          "Persist `sysctl` kernel parameters, configure persistent `systemd-journald` storage and custom targets, lock down `atd`, and supervise airgapped Podman containers with systemd Quadlets.",
        problems: [
          "lfcs-sysctl-kernel-tuning",
          "lfcs-journald-persist-and-targets",
          "lfcs-at-and-batch-scheduling",
          "lfcs-podman-container-lifecycle",
          "lfcs-podman-build-containerfile",
          "lfcs-podman-systemd-quadlet",
        ],
      },
    ],
  },
  {
    slug: "linux-networking-and-firewalls",
    name: "Linux Networking & Firewalls",
    description:
      "Configure name resolution, OpenSSH hardening, Nginx reverse proxies and TLS, `rsync`, packet forensics, and live UFW, `nftables`, IPv4 NAT routing, Netplan, `tcpdump`, and Chrony inside real Ubuntu containers and Firecracker VMs.",
    image: "",
    sections: [
      {
        title: "DNS, SSH & Socket Diagnostics",
        description:
          "Configure `/etc/hosts` and NSS resolution, harden OpenSSH server and client keys, resolve TCP port conflicts with `ss`, and mirror trees with `rsync`.",
        problems: [
          "lfcs-etc-hosts-and-nsswitch",
          "lfcs-sshd-hardening",
          "lfcs-ssh-keys-and-client-config",
          "lfcs-ss-port-conflict-fix",
          "lfcs-rsync-mirror-and-exclude",
        ],
      },
      {
        title: "Nginx, TLS & Traffic Forensics",
        description:
          "Repair broken Nginx sites, deploy reverse proxies and self-signed HTTPS, troubleshoot local HTTP services, and inspect pcaps with `tcpdump`.",
        problems: [
          "lfcs-fix-broken-nginx",
          "lfcs-nginx-reverse-proxy",
          "lfcs-nginx-tls-self-signed",
          "lfcs-http-socket-troubleshoot",
          "lfcs-pcap-traffic-forensics",
        ],
      },
      {
        title: "Live Firewalls, Routing, Netplan & Time",
        description:
          "Enforce live UFW and persistent `nftables` rulesets, configure IPv4 routing and MASQUERADE NAT, apply Netplan live via `systemd-networkd`, triage live packets, and sync UTC time with Chrony.",
        problems: [
          "lfcs-ufw-host-firewall",
          "lfcs-nftables-ruleset-persistence",
          "lfcs-ip-routing-and-netns-nat",
          "lfcs-netplan-live-apply",
          "lfcs-live-tcpdump-and-ss-triage",
          "lfcs-chrony-and-timedatectl",
        ],
      },
    ],
  },
  {
    slug: "linux-storage-and-lvm",
    name: "Linux Storage & LVM",
    description:
      "Triage inode exhaustion, reclaim deleted open files with `lsof +L1`, run incremental tar backups, and provision GPT partitions, ext4/XFS filesystems, LVM stacks, snapshots, swap tiers, and hardened mounts on real virtio block devices.",
    image: "",
    sections: [
      {
        title: "Capacity, Inodes & Backups",
        description:
          "Resolve inode exhaustion, reclaim space held by unlinked open files with `lsof +L1`, and run GNU `tar` incremental backups and restores.",
        problems: [
          "lfcs-inode-exhaustion-triage",
          "lfcs-lsof-deleted-open-files",
          "lfcs-incremental-tar-backup",
        ],
      },
      {
        title: "Partitions, Filesystems & Mounts",
        description:
          "Partition real virtio block devices, format ext4 and hardened XFS with online growth, tune swap tiers, repair broken `/etc/fstab` and dirty ext4 volumes, and enforce read-only bind mounts.",
        problems: [
          "lfcs-partition-ext4-fstab",
          "lfcs-xfs-mount-options-grow",
          "lfcs-swap-partition-and-file",
          "lfcs-fstab-and-ext4-repair",
          "lfcs-bind-mount-and-mount-options",
        ],
      },
      {
        title: "LVM Volumes & Snapshots",
        description:
          "Provision full PV/VG/LV stacks, extend volume groups and ext4 filesystems online, and capture consistent backups with LVM snapshots.",
        problems: [
          "lfcs-lvm-provision-stack",
          "lfcs-lvm-online-extend",
          "lfcs-lvm-snapshot-backup",
        ],
      },
    ],
  },
  {
    slug: "sre-incidents",
    name: "Production SRE Incidents",
    description:
      "Respond to realistic multi-service outages and host-level production incidents in Ubuntu 24.04 containers with isolated upstream sidecars and live environment verification.",
    image: "",
    sections: [
      {
        title: "Reverse Proxy & Upstream Incidents",
        description:
          "Triage 502 bad upstream routes, dropped reverse-proxy headers, 504 upstream timeouts, overzealous rate-limiting lockouts, and rotated API bearer tokens against isolated multi-service sidecars.",
        problems: [
          "sre-nginx-502-bad-upstream",
          "sre-nginx-proxy-headers",
          "sre-nginx-upstream-timeout",
          "sre-nginx-rate-limit-lockout",
          "sre-api-token-rotation",
        ],
      },
      {
        title: "Host, TLS & Automation Triage",
        description:
          "Resolve broken Nginx TLS certificate/key mismatches, reclaim deleted open log file descriptors without interrupting sibling daemons, and repair stalled nightly backup cron automation.",
        problems: [
          "sre-nginx-tls-cert-mismatch",
          "sre-deleted-log-fd-leak",
          "sre-broken-backup-cron",
        ],
      },
    ],
  },

  // ── Kubernetes (5 series · 25 labs) ──────────────────────────────────────
  {
    slug: "k8s-workloads-and-storage",
    name: "Kubernetes Workloads & Storage",
    description:
      "Design multi-container Pods with init containers, adapter sidecars, shared volumes, static and dynamic PersistentVolumes, parallel batch Jobs, and scheduled CronJobs inside airgapped single-node `k3s` Firecracker microVMs.",
    image: "",
    sections: [
      {
        title: "Multi-Container Pods & Persistent Batch Jobs",
        description:
          "Build Pods sharing `emptyDir` volumes across init, main, and sidecar containers, and schedule CronJobs writing to bound PVCs.",
        problems: ["ckad-init-sidecar-pod", "ckad-cronjob-and-pvc-backup"],
      },
      {
        title: "Parallel Jobs, Adapter Sidecars & Static Storage",
        description:
          "Run parallel batch Jobs with deadlines, stream formatted access logs through adapter sidecars, and bind static Retain PersistentVolumes.",
        problems: [
          "k8s-job-parallelism-and-deadline",
          "k8s-adapter-sidecar-logging",
          "k8s-static-pv-pvc-reclaim",
        ],
      },
    ],
  },
  {
    slug: "k8s-deployments-and-packaging",
    name: "Kubernetes Deployments & Packaging",
    description:
      "Manage zero-downtime RollingUpdate Deployments, rollbacks, canary traffic splits, offline Helm v4 chart releases, and Kustomize production overlays.",
    image: "",
    sections: [
      {
        title: "Rollouts, Rollbacks & Helm Releases",
        description:
          "Recover stalled Deployment rollouts cleanly and manage offline Helm chart installations, upgrades, and rollbacks.",
        problems: [
          "ckad-deployment-rollout-rollback",
          "ckad-helm-chart-upgrade-rollback",
          "k8s-rollout-pause-scale-strategy",
        ],
      },
      {
        title: "Canary Releases & Kustomize Overlays",
        description:
          "Split live Service traffic across stable and canary Deployments and ship environment-specific manifests with Kustomize overlays.",
        problems: ["k8s-canary-traffic-split", "k8s-kustomize-overlays-deploy"],
      },
    ],
  },
  {
    slug: "k8s-observability-and-debugging",
    name: "Kubernetes Observability & Debugging",
    description:
      "Diagnose CrashLoopBackOff Pods with events and targeted container logs, repair failing liveness and readiness probes, and protect slow-starting apps with startup probes.",
    image: "",
    sections: [
      {
        title: "Probes & Multi-Container Log Triage",
        description:
          "Inspect kubelet probe events and container-scoped logs to fix failing health checks and broken workload configs.",
        problems: [
          "ckad-probes-and-crashloop-triage",
          "ckad-multi-container-logs-and-debug",
          "k8s-oomkilled-and-pending-triage",
          "k8s-api-deprecation-migration",
          "k8s-exec-tcp-probes-and-events",
        ],
      },
    ],
  },
  {
    slug: "k8s-config-and-security",
    name: "Kubernetes Config & Security",
    description:
      "Inject ConfigMaps and owner-read-only Secrets, enforce least-privilege RBAC Roles and RoleBindings, extend the API with CRDs, and harden Pod `securityContext`, ServiceAccount tokens, `fsGroup`, and Linux capabilities.",
    image: "",
    sections: [
      {
        title: "ConfigMaps, Secrets, RBAC & Pod Hardening",
        description:
          "Mount read-only `0400` Secret volumes, inject ConfigMaps via `envFrom`, scope ServiceAccount RBAC, and enforce non-root read-only containers.",
        problems: [
          "ckad-configmap-secret-projected-vol",
          "ckad-rbac-and-security-context",
          "k8s-resourcequota-and-limitrange",
        ],
      },
      {
        title: "CRDs, ServiceAccount Tokens & Capabilities",
        description:
          "Create schema-validated custom resources from CRDs, disable ServiceAccount token automounting, apply `fsGroup` volume ownership, and grant minimal Linux capabilities.",
        problems: [
          "k8s-crd-and-custom-resource",
          "k8s-sa-token-fsgroup-capabilities",
        ],
      },
    ],
  },
  {
    slug: "k8s-services-and-networking",
    name: "Kubernetes Services & Networking",
    description:
      "Troubleshoot ClusterIP and NodePort Service selectors and Endpoints, expose StatefulSets with Headless CoreDNS Services, enforce cross-namespace ingress and egress NetworkPolicies, and configure multi-port Services and Ingress routing.",
    image: "",
    sections: [
      {
        title: "Services, Endpoints & NetworkPolicies",
        description:
          "Repair mismatched Service selectors and enforce namespace-wide default-deny ingress rules with explicit allowlists.",
        problems: [
          "ckad-service-selector-endpoints-fix",
          "ckad-networkpolicy-zero-trust",
        ],
      },
      {
        title: "Headless DNS, Cross-Namespace Egress & Ingress",
        description:
          "Resolve per-pod StatefulSet FQDNs via CoreDNS, enforce cross-namespace ingress and egress NetworkPolicies, and configure multi-port, ExternalName, and Ingress routing.",
        problems: [
          "k8s-headless-service-and-coredns",
          "k8s-cross-ns-networkpolicy-egress",
          "k8s-ingress-and-multiport-service",
        ],
      },
    ],
  },
]
