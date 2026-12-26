# Content Writing Style Guide

Standards for writing crisp, exam-realistic learner content across `packages/problems/data/`.

---

## 0. Slug & Series Naming Convention

- **Name new problem slugs by technology or topic — NEVER by certification exam or track name.**
  - Use durable technology/topic prefixes such as `k8s-*`, `systemd-*`, `linux-*`, `sre-*`, or descriptive topic slugs (`log-*`, `curl-*`, etc.).
  - **Never** prefix new problem slugs or series slugs with exam/track names such as `lfcs-`, `ckad-`, `cka-`, or `rhcsa-`. Exam tracks compose topic-only Series many-to-many in `apps/website/src/lib/tracks.ts`, so a single lab or series can cleanly belong to multiple certification tracks without renaming URLs.
  - Existing legacy `lfcs-*` and `ckad-*` problem slugs are preserved for backwards-compatible URLs and submission history, but all new problems and series must follow topic-based naming.

---

## 1. Problem Summaries (`description` in `config.ts`)

The summary is the line under the title. It also appears in browse, daily, series, tracks, wiki pages, search and search engine results.

- **One short plain sentence** saying what the learner will do, like a subtitle. Aim for **90 characters or fewer**; more than **110** fails `apps/website/test/lib/problem-summaries.spec.ts`.
- **No lists of settings, flags, file paths or exact values.** Those belong in `page.md`, which must state everything that is graded.
- Don't repeat the title, name the key command or give away the cause of a fault.

For `ckad-cronjob-and-pvc-backup`:

- **Good:** _"Back up to a persistent volume every 15 minutes with a CronJob."_
- **Bad:** _"In namespace backups, provision a 100Mi ReadWriteOnce PersistentVolumeClaim named backup-pvc (using the default local-path StorageClass) and a CronJob named nightly-backup (concurrencyPolicy: Forbid, backoffLimit: 2) …"_

---

## 2. Problem Descriptions (`page.md`)

- **Target length:** **~80–150 words**. Learners read prompts under time pressure (especially in timed mock exams) — every sentence must carry signal.
- **Voice:** Direct, technical, and outcome-oriented. Avoid storytelling filler, conceptual lectures (save those for Wiki study guides/editorials), and UI chrome instructions (_"click Evaluate Environment"_, _"switch to the terminal tab"_).

### Standard Structure

1. **`# Problem Statement`** — **1–2 crisp sentences** setting the real-world scenario, existing resources (if any), and concrete goal.
2. **`# Requirements`** — Scannable, **outcome-focused** bullet list of exact observable targets:
   - Include every graded identifier verbatim: filenames, paths, namespaces, resource names, labels, ports, env vars, permissions, exit codes, and expected responses.
   - **Never** paste solution commands, copy-pasteable shell loops (`while true; do ...`), or `kubectl` / `systemctl` command recipes into Requirements.
3. **`# Environment` or `# Notes`** _(optional, max 1–2 short bullets)_ — Use **only** for genuine environment constraints (for example, stating airgapped pre-loaded images and `imagePullPolicy: Never` **once** rather than repeating it on every container).
4. **No `# Verification Checklist` spoilers** — Avoid listing diagnostic commands that mirror `verify.sh` or give away how to solve/debug the task. Put diagnostic approaches in Hint 2 or the Wiki editorial instead.

### Before vs. After Example

#### Before (284 words — bloated, repetitive, spoils commands & UI chrome)

```markdown
# Problem Statement

In Kubernetes application design, **init containers** prepare files or configuration before the main workload starts, while **sidecar containers** run alongside the main container and share ephemeral storage via an `emptyDir` volume.

Your cluster runs 100% airgapped with pre-loaded local images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`). Always set **`imagePullPolicy: Never`** so `kubelet` uses the local images without attempting external pulls.

Create namespace **`app-design`** and deploy a multi-container Pod named **`web-bundle`** that uses a shared `emptyDir` volume across an init container, an Nginx web container, and a BusyBox sidecar container. Make your changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Namespace & Pod**:
   - Create namespace **`app-design`**.
   - Create Pod **`web-bundle`** in namespace **`app-design`**.
2. **Shared `emptyDir` volume**:
   - Define an `emptyDir: {}` volume on the Pod and mount it in all three containers.
3. **Init container**:
   - Uses image **`busybox:1.36`** with **`imagePullPolicy: Never`**.
   - Mounts the shared `emptyDir` volume at **`/work`**.
   - Writes HTML containing **`Init Ready CKAD`** to **`/work/index.html`** and exits `0`.
4. **Main Nginx container**:
   - Uses image **`nginx:1.27-alpine`** with **`imagePullPolicy: Never`**.
   - Exposes `containerPort: 80`.
   - Mounts the same shared `emptyDir` volume at **`/usr/share/nginx/html`**.
5. **Sidecar container**:
   - Uses image **`busybox:1.36`** with **`imagePullPolicy: Never`**.
   - Mounts the same shared `emptyDir` volume at **`/work`**.
   - Stays running (e.g., `while true; do cat /work/index.html >/dev/null; sleep 10; done`).

# Verification Checklist

- `kubectl get pod web-bundle -n app-design -o wide`
- `POD_IP=$(kubectl get pod web-bundle -n app-design -o jsonpath='{.status.podIP}')`
- `curl -fsS "http://${POD_IP}:80/"`
```

#### After (135 words — crisp, exam-realistic, 100% of graded requirements preserved)

```markdown
# Problem Statement

Deploy a multi-container Pod named **`web-bundle`** in namespace **`app-design`** where an init container generates HTML into a shared **`emptyDir`** volume served by Nginx and readable by a BusyBox sidecar.

# Requirements

- Create namespace **`app-design`** and Pod **`web-bundle`** sharing one `emptyDir` volume across all three containers:
  - **Init container** (`busybox:1.36`): mounts the volume at **`/work`**, writes HTML containing **`Init Ready CKAD`** to **`/work/index.html`**, and exits `0`.
  - **Web container** (`nginx:1.27-alpine`, port **`80`**): mounts the same volume at **`/usr/share/nginx/html`** and serves `index.html` over HTTP on port `80`.
  - **Sidecar container** (`busybox:1.36`): mounts the same volume (e.g., **`/work`**) and stays `Running` and `Ready` with access to `index.html`.
- Both main containers must reach `Running` and `Ready` (`2/2`).

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
```

---

## 3. Progressive Hints (`hints/1.md` → `hints/2.md` → `hints/3.md`)

Provide 3 progressive hints per problem so learners can unstick themselves without spoiling the whole solution:

| File         | Purpose                                                                     | Avoid                                         |
| ------------ | --------------------------------------------------------------------------- | --------------------------------------------- |
| `hints/1.md` | **Direction:** Name the concept, subsystem, or tool to look at.             | Full commands, flags, or YAML blocks.         |
| `hints/2.md` | **Targeting:** Key flag, file path, spec field, or diagnostic command.      | Complete copy-pasteable solution scripts.     |
| `hints/3.md` | **Near-solution:** Concrete pattern, exact field layout, or primary gotcha. | Pasting the entire turnkey multi-step script. |

---

## 4. Wiki Editorials (`packages/problems/data/wiki/pages/<slug>.mdx`)

Keep editorials concise (**~150–300 words**), always using this uniform 4-section template and explicit fenced code block language tags (`bash`, `sh`, `yaml`, `ini`):

````markdown
## Approach

2–3 sentences explaining the underlying mechanism and why this solution works.

## Verified Solution

```bash
# Clean, tested, reproducible commands matching config.ts tests
```

## Step-by-Step Breakdown

- Bullet breakdown of the key flags, manifest fields, or system calls.

## Common Pitfalls

- 2–3 concrete mistakes learners hit (and why grading rejects them).
````

---

## 5. Certification Study Guides (`*-guide-*.mdx`)

Domain study guides (`lfcs-guide-*.mdx`, `ckad-guide-*.mdx`) follow a scannable exam-prep layout:

1. **`## Exam Overview`** — Domain weight percentage, scope summary, and link back to `/tracks/<slug>`.
2. **`## Official Exam Objectives`** — Concise bullet list aligned with the syllabus.
3. **`## High-Frequency Command Cheat Sheet`** — Compact Markdown tables or annotated code blocks of high-signal exam commands.
4. **`## Common Exam Traps`** — Short list of subtle gotchas (e.g., `daemon-reload`, `imagePullPolicy: Never`, `envFrom` reload semantics).
5. **`## Practice Labs`** — Direct `<ProblemLink slug="..." />` references to matching hands-on labs.
