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
  {
    slug: "shell-basics",
    name: "Shell Basics",
    description:
      "Before you wrangle logs and bully APIs, learn to speak fluent shell: where output goes, how variables behave, and how to make decisions.",
    image: "",
    sections: [
      {
        title: "First Steps",
        description:
          "Start at square one: print text to the terminal with `echo` and read files with `cat`.",
        problems: ["say-hello", "cat-out-loud"],
      },
      {
        title: "Talking Back",
        description:
          "Your commands have a lot to say. Point it at a file with `>` and `>>`, and learn which of the two is a paper shredder.",
        problems: ["dear-diary", "dont-overwrite-grandma"],
      },
      {
        title: "Two Streams",
        description:
          "Every program talks through two mouths: standard output for the good stuff, standard error for the complaining. Send each one where it belongs.",
        problems: ["shhh-errors", "two-buckets"],
      },
      {
        title: "Command Chaining",
        description:
          "`&&`, `||` and `;`: run the next thing only when it makes sense, and always have a backup plan (it's usually takeout).",
        problems: ["coffee-or-takeout"],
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
          "Exit codes, `if`, `case` and `for`: teach your scripts to make choices, and to do the boring stuff thirty times so you don't have to.",
        problems: [
          "flaky-or-not",
          "exit-stage-left",
          "traffic-light",
          "thirty-days-of-files",
        ],
      },
    ],
  },
  {
    slug: "file-management",
    name: "File Management",
    description: "Manage your files without leaving the terminal.",
    image: "",
    sections: [
      {
        title: "Locating Files",
        description: "When locating files, `find` is your best friend.",
        problems: ["find-that-file", "show-hidden-files", "count-files"],
      },
      {
        title: "Moving And Renaming",
        description:
          "From the perspective of your computer, these are the same thing. Try out the following problems to get a feel for how to move and rename files.",
        problems: ["move-that-file", "move-and-rename", "bulk-move"],
      },

      {
        title: "Removing Files",
        description:
          "Removing files is a dangerous operation. Make sure you know what you're doing before you do it.",
        problems: [
          "rm-that-file",
          "wipe-that-folder",
          "nuke-all-matches",
          "mdx-no-more",
        ],
      },
      {
        title: "Copying & Organizing",
        description:
          "Back things up before you wreck them, sort the chaos, and flatten the nesting. Your boss is watching, and this time he's taking notes.",
        problems: [
          "backup-before-you-wreck",
          "sort-by-extension",
          "flatten-the-folders",
        ],
      },
    ],
  },
  {
    slug: "parsing",
    description: "Turn raw data into something useful.",
    name: "Parsing",
    image: "",
    sections: [
      {
        title: "Parsing JSON",
        description:
          "Many tools and network requests respond using JSON. Learn how to take some JSON output and turn it into something useful.",
        problems: [
          "filter-logs",
          "combine-json",
          "get-it-curl",
          "post-it",
          "post-with-token",
        ],
      },
      {
        title: "Regular Expressions with GREP",
        description:
          "When you don't have a JSON output, you have to parse it yourself. There are many tools for this and `grep` is one of them.",
        problems: [
          "grep-mail",
          "grep-version",
          "grep-version-2",
          "mdx-no-more",
        ],
      },
    ],
  },
  {
    slug: "text-surgery",
    name: "Text Surgery",
    description:
      "Scalpels out. Slice, stitch, sort and count text with the classic Unix tools: `tr`, `cut`, `sort`, `uniq`, `sed`, `awk`, `rev` and `tac`.",
    image: "",
    sections: [
      {
        title: "Counting Text",
        description:
          "`wc` counts lines and words in a flash—just watch out for that filename it likes to sneak into the output.",
        problems: ["count-lines", "count-words"],
      },
      {
        title: "Slicing & Dicing",
        description:
          "Pick out exactly the characters, lines and columns you need, and leave the rest on the cutting board.",
        problems: [
          "shout-it-out",
          "line-forty-two",
          "crew-manifest",
          "backwards-day",
        ],
      },
      {
        title: "Sorting Things Out",
        description:
          "`sort` and `uniq`, the dynamic duo. One lines everything up, the other knocks out the copies.",
        problems: ["one-of-each", "top-of-the-pops", "word-up"],
      },
      {
        title: "Search & Replace",
        description:
          "`sed` and friends: edit text without ever opening an editor. Your mouse will feel left out.",
        problems: ["redact-the-ex", "between-the-lines", "does-it-spark-joy"],
      },
      {
        title: "Number Crunching",
        description:
          "`awk` does the maths so you don't have to. It can't do your taxes. Yet.",
        problems: ["penny-pincher"],
      },
    ],
  },
  {
    slug: "data-wrangling",
    name: "Data Wrangling",
    description:
      "The sequel to Parsing. Group, reshape, join and convert JSON, CSV, .env and INI files until your boss finally stops asking for it as a spreadsheet.",
    image: "",
    sections: [
      {
        title: "JSON Gymnastics",
        description:
          "`jq` beyond `.key`: grouping, recursion and reshaping. Stretch first, these filters bend in ways you didn't know JSON could.",
        problems: ["group-chat", "json-to-csv", "buried-treasure"],
      },
      {
        title: "CSV & Friends",
        description:
          "Joins, pivots and the horrors of quoted fields. Spreadsheets were a mistake, but now they're your mistake.",
        problems: [
          "csv-to-json",
          "csv-to-json-2",
          "join-the-party",
          "pivot-the-grades",
          "comma-chaos",
        ],
      },
      {
        title: "Config Files",
        description:
          "Every app has a config file, and no two of them agree on a format. Read them, convert them, and find that one value buried in the wrong section.",
        problems: ["env-to-json", "ini-detective"],
      },
    ],
  },
  {
    slug: "secrets-and-ciphers",
    name: "Secrets & Ciphers",
    description:
      "Spies, pirates and paranoid friends keep sending you encoded messages. Decode them, crack them, and catch whoever tampered with your downloads.",
    image: "",
    sections: [
      {
        title: "Encodings",
        description:
          "base64 and hex: ways of hiding text in plain sight that fool exactly nobody with a terminal.",
        problems: ["base64-postcard", "hex-marks-the-spot"],
      },
      {
        title: "Ciphers",
        description:
          "ROT13, Caesar, and a seven-layer cake of both. Real cryptographers, look away now.",
        problems: ["rot13-roulette", "caesar-salad", "layer-cake"],
      },
      {
        title: "Integrity",
        description:
          "Passwords hiding in binaries and downloads that aren't what they claim to be. Trust nothing; check everything.",
        problems: ["strings-attached", "trust-but-verify"],
      },
    ],
  },
  {
    slug: "archive-janitor",
    name: "Archive Janitor",
    description:
      "Tarballs, zips, empty files, duplicates and disk hogs. Become the janitor every server deserves. 🧹",
    image: "",
    sections: [
      {
        title: "Unpacking",
        description:
          "`tar`, `gzip`, `zip` and every combination of them. Somebody, somewhere, thought one layer of compression wasn't enough.",
        problems: ["unwrap-the-present", "zip-peek", "matryoshka"],
      },
      {
        title: "Cleaning House",
        description:
          "Find the junk that's eating your disk and get rid of it. Grab a mop: `find`, `du` and `md5sum` are in the closet.",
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
    slug: "log-detective",
    name: "Log Detective",
    description:
      "Your Twitter clone went viral and the access logs are piling up. Grab your magnifying glass: count visitors, hunt down errors and unmask the bots, using nothing but pipes.",
    image: "",
    sections: [
      {
        title: "Counting Heads",
        description:
          "Every case starts with the facts. Who knocked, what did they get, and when does everyone arrive at once?",
        problems: ["who-knocked", "status-report", "rush-hour"],
      },
      {
        title: "Hunting Errors",
        description:
          "Something is broken, something is slow, and something crashed at 3 a.m. Follow the clues, even the ones logrotate tried to hide.",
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
          "Not every visitor is human. Some are scrapers, some are bots, and one is Grandma refreshing her feed. Learn to tell them apart.",
        problems: ["bot-hunter"],
      },
    ],
  },
  {
    slug: "talking-to-servers",
    name: "Talking to Servers",
    description:
      "Your Twitter clone at `api:4000` is back, and it has learned new tricks. Headers, status codes, auth, cookies, pagination and retries: all with `curl`.",
    image: "",
    sections: [
      {
        title: "Reading the Room",
        description:
          "A response is more than its body. Learn to read the status code, eavesdrop on the headers and ask questions the server actually understands.",
        problems: ["pulse-check", "header-whisperer", "search-party"],
      },
      {
        title: "Getting In",
        description:
          "Some doors need a password, others need a cookie. Grandpa's vault and the admin dashboard are waiting.",
        problems: ["grandpas-vault", "cookie-monster"],
      },
      {
        title: "Making Changes",
        description:
          "`PUT` and `DELETE`: fixing your mistakes, erasing other people's, and living with the consequences.",
        problems: ["fix-the-typo", "delete-the-evidence"],
      },
      {
        title: "Persistence",
        description:
          "Servers paginate, servers nap, servers fail. You keep going until they cooperate.",
        problems: ["page-turner", "try-try-again"],
      },
    ],
  },
  {
    slug: "lfcs-labs",
    name: "LFCS Hands-On Labs",
    description:
      "Exam-style Linux Foundation Certified System Administrator labs running in real Ubuntu 24.04 containers with interactive PTY terminals and live environment grading.",
    image: "",
    sections: [
      {
        title: "Essential Commands",
        description:
          "Master hard and symbolic links, find/exec triage, config file surgery, Git conflict resolution and cherry-picking, ACL-preserving tar backups, inode forensics, and Bash health-monitoring scripts.",
        problems: [
          "lfcs-hard-and-soft-links",
          "lfcs-find-exec-triage",
          "lfcs-vim-config-surgery",
          "lfcs-git-branch-and-merge-fix",
          "lfcs-git-stash-and-cherry-pick",
          "lfcs-tar-preserve-acls-and-perms",
          "lfcs-inode-and-stat-forensics",
          "lfcs-shell-script-health-monitor",
        ],
      },
      {
        title: "Users & Groups",
        description:
          "Manage local accounts, password aging, offboarding, /etc/skel templates, special permission bits, scoped sudoers rules, POSIX ACLs, umask, PAM limits, and account security.",
        problems: [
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
      },
      {
        title: "Operations & Deployment",
        description:
          "Manage process signals and priorities, schedule and repair cron jobs, author and verify systemd service and timer units, configure logrotate policies, audit local dpkg packages, configure system-wide profiles, triage incident logs, and recover broken daemons.",
        problems: [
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
        ],
      },
      {
        title: "Networking",
        description:
          "Configure name resolution, harden OpenSSH, resolve TCP port conflicts, deploy Nginx reverse proxies and self-signed TLS, author Netplan v2 configs, mirror trees with rsync, troubleshoot HTTP sockets, and analyze pcaps with tcpdump.",
        problems: [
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
        ],
      },
      {
        title: "Storage",
        description:
          "Triage inode exhaustion, reclaim disk space from deleted open files with lsof +L1, author and validate /etc/fstab, run GNU tar incremental backups, and prepare swapfiles and sparse disk images.",
        problems: [
          "lfcs-inode-exhaustion-triage",
          "lfcs-lsof-deleted-open-files",
          "lfcs-fstab-authoring",
          "lfcs-incremental-tar-backup",
          "lfcs-sparse-and-swap-prep",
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
  {
    slug: "systemd-operations",
    name: "Systemd & Linux VM Operations",
    description:
      "Master real PID 1 systemd, bare-metal Linux storage, live host networking & firewalls, kernel tuning, and offline Podman containers inside isolated Firecracker KVM microVMs: diagnose broken services with journalctl, schedule timers and at jobs, enforce cgroup v2 limits, provision partitions/LVM/XFS/swap, configure UFW/nftables/NAT/Netplan/Chrony, triage live traffic with tcpdump, persist sysctl & journald, and deploy Podman Quadlets.",
    image: "",
    sections: [
      {
        title: "Services, Timers & Resource Confinement",
        description:
          "Operate real systemd services, calendar timers, cgroup v2 resource limits, sandboxing, and drop-in overrides in live Ubuntu 24.04 microVMs.",
        problems: [
          "systemd-broken-service",
          "systemd-timer-log-rotator",
          "systemd-resource-cgroup-limits",
          "systemd-dropin-override-triage",
        ],
      },
      {
        title: "Activation, Ordering & Fleet Patterns",
        description:
          "Configure on-demand socket activation, multi-service Type=notify readiness ordering, parameterized @.service templates, and automatic path-unit reload watchers.",
        problems: [
          "systemd-socket-activation",
          "systemd-dependency-ordering-boot",
          "systemd-template-multi-instance",
          "systemd-path-unit-watcher",
        ],
      },
      {
        title: "LFCS Storage, LVM & Filesystems",
        description:
          "Partition real virtio block devices, format ext4 and hardened XFS with online growth, provision and extend LVM stacks, back up via LVM snapshots, tune swap partitions and files, repair broken /etc/fstab and dirty ext4 volumes, and enforce read-only bind mounts.",
        problems: [
          "lfcs-partition-ext4-fstab",
          "lfcs-xfs-mount-options-grow",
          "lfcs-lvm-provision-stack",
          "lfcs-lvm-online-extend",
          "lfcs-lvm-snapshot-backup",
          "lfcs-swap-partition-and-file",
          "lfcs-fstab-and-ext4-repair",
          "lfcs-bind-mount-and-mount-options",
        ],
      },
      {
        title: "LFCS Networking & Firewalls",
        description:
          "Enforce live UFW and persistent nftables firewalls across isolated peer namespaces, route and source-NAT traffic with MASQUERADE, apply Netplan v2 configs live via systemd-networkd, triage packets with tcpdump and ss, and configure UTC timekeeping with Chrony.",
        problems: [
          "lfcs-ufw-host-firewall",
          "lfcs-nftables-ruleset-persistence",
          "lfcs-ip-routing-and-netns-nat",
          "lfcs-netplan-live-apply",
          "lfcs-live-tcpdump-and-ss-triage",
          "lfcs-chrony-and-timedatectl",
        ],
      },
      {
        title: "LFCS Kernel, Scheduling & Containers",
        description:
          "Persist production sysctl kernel tuning, configure persistent systemd-journald storage and custom targets, lock down atd one-off scheduling, and run, build, and supervise airgapped Podman containers with systemd Quadlet units.",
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
    slug: "ckad-labs",
    name: "CKAD Kubernetes Labs",
    description:
      "Hands-on Certified Kubernetes Application Developer labs running inside real, 100% airgapped single-node k3s Firecracker microVMs across all 5 official CNCF / Linux Foundation exam domains.",
    image: "",
    sections: [
      {
        title: "Application Design & Build",
        description:
          "Build multi-container Pods with init containers, sidecars, shared emptyDir volumes, and scheduled CronJobs writing to PersistentVolumeClaims.",
        problems: ["ckad-init-sidecar-pod", "ckad-cronjob-and-pvc-backup"],
      },
      {
        title: "Application Deployment",
        description:
          "Diagnose and roll back stalled zero-downtime RollingUpdate Deployments and install or upgrade offline Helm chart releases.",
        problems: [
          "ckad-deployment-rollout-rollback",
          "ckad-helm-chart-upgrade-rollback",
        ],
      },
      {
        title: "Observability & Maintenance",
        description:
          "Repair failing liveness and readiness probes, add startup probes, and debug crashing multi-container Pods through targeted container logs.",
        problems: [
          "ckad-probes-and-crashloop-triage",
          "ckad-multi-container-logs-and-debug",
        ],
      },
      {
        title: "Environment, Config & Security",
        description:
          "Inject ConfigMaps via envFrom, mount read-only 0400 Secret volumes, enforce least-privilege RBAC, and harden Pod securityContexts.",
        problems: [
          "ckad-configmap-secret-projected-vol",
          "ckad-rbac-and-security-context",
        ],
      },
      {
        title: "Services & Networking",
        description:
          "Repair broken ClusterIP and NodePort Service selectors and Endpoints, and enforce zero-trust pod-to-pod ingress with live kube-router NetworkPolicies.",
        problems: [
          "ckad-service-selector-endpoints-fix",
          "ckad-networkpolicy-zero-trust",
        ],
      },
    ],
  },
]
