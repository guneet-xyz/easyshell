export type SubmissionTestcaseSnapshot = {
  status: string
  passed: boolean | null
}

export type ScriptCelebrationDecisionInput = {
  submissionId: number
  sawInProgress: boolean
  testcases: ReadonlyArray<SubmissionTestcaseSnapshot>
  celebratedIds?: ReadonlySet<number>
  disableCelebration?: boolean
  prefersReducedMotion?: boolean
}

export type LiveVerifyCelebrationDecisionInput = {
  submissionId: number
  passed: boolean
  celebratedIds?: ReadonlySet<number>
  disableCelebration?: boolean
  prefersReducedMotion?: boolean
}

export type CelebrationDecisionInput =
  ScriptCelebrationDecisionInput | LiveVerifyCelebrationDecisionInput

const celebratedSubmissionIds = new Set<number>()

const CELEBRATION_PALETTE = [
  "#10b981", // emerald-500
  "#34d399", // emerald-400
  "#14b8a6", // teal-500
  "#f59e0b", // amber-500
  "#06b6d4", // cyan-500
  "#84cc16", // lime-500
] as const

const DEFAULT_DURATION_MS = 1800

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  height: number
  color: string
  rotation: number
  vRotation: number
  tilt: number
  vTilt: number
  shape: "ribbon" | "dot"
}

export function isSubmissionInProgress(
  testcases: ReadonlyArray<SubmissionTestcaseSnapshot>,
): boolean {
  return testcases.some(
    (testcase) =>
      testcase.status === "pending" || testcase.status === "running",
  )
}

export function isSubmissionAllPassed(
  testcases: ReadonlyArray<SubmissionTestcaseSnapshot>,
): boolean {
  return (
    testcases.length > 0 &&
    testcases.every(
      (testcase) => testcase.status === "finished" && testcase.passed === true,
    )
  )
}

export function isReducedMotionPreferred(
  win?: Pick<Window, "matchMedia"> | null,
): boolean {
  const target =
    win !== undefined ? win : typeof window !== "undefined" ? window : null
  if (!target || typeof target.matchMedia !== "function") return false
  try {
    return target.matchMedia("(prefers-reduced-motion: reduce)").matches
  } catch {
    return false
  }
}

export function hasCelebratedSubmission(submissionId: number): boolean {
  return celebratedSubmissionIds.has(submissionId)
}

export function markSubmissionCelebrated(submissionId: number): void {
  if (Number.isInteger(submissionId) && submissionId > 0) {
    celebratedSubmissionIds.add(submissionId)
  }
}

export function resetCelebratedSubmissionsForTest(): void {
  celebratedSubmissionIds.clear()
}

export function shouldTriggerCelebration(
  input: CelebrationDecisionInput,
): boolean {
  if (input.disableCelebration) return false
  if (input.prefersReducedMotion) return false
  if (!Number.isInteger(input.submissionId) || input.submissionId <= 0) {
    return false
  }

  const seen = input.celebratedIds ?? celebratedSubmissionIds
  if (seen.has(input.submissionId)) return false

  if ("testcases" in input) {
    return input.sawInProgress && isSubmissionAllPassed(input.testcases)
  }

  return input.passed === true
}

export function triggerSolveCelebration(options?: {
  durationMs?: number
}): () => void {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    !document.body ||
    isReducedMotionPreferred()
  ) {
    return () => {}
  }

  const durationMs = options?.durationMs ?? DEFAULT_DURATION_MS
  const canvas = document.createElement("canvas")
  canvas.dataset.testid = "solve-celebration-canvas"
  canvas.setAttribute("aria-hidden", "true")
  canvas.style.position = "fixed"
  canvas.style.inset = "0"
  canvas.style.width = "100vw"
  canvas.style.height = "100vh"
  canvas.style.pointerEvents = "none"
  canvas.style.zIndex = "60"

  const ctx = canvas.getContext("2d")
  if (!ctx) return () => {}

  let width = window.innerWidth
  let height = window.innerHeight

  const syncCanvasSize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    width = window.innerWidth
    height = window.innerHeight
    canvas.width = Math.max(1, Math.floor(width * dpr))
    canvas.height = Math.max(1, Math.floor(height * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  syncCanvasSize()
  document.body.appendChild(canvas)

  const particleCount = width < 640 ? 60 : 88
  const origins = [
    { x: width * 0.35, y: height * 0.28 },
    { x: width * 0.65, y: height * 0.28 },
  ]

  const particles: Particle[] = Array.from(
    { length: particleCount },
    (_, i) => {
      const origin = origins[i % origins.length]!
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9
      const speed = 4.5 + Math.random() * 8.5
      const size = 5 + Math.random() * 5
      return {
        x: origin.x + (Math.random() - 0.5) * 32,
        y: origin.y + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.2,
        size,
        height: size * (0.45 + Math.random() * 0.45),
        color: CELEBRATION_PALETTE[i % CELEBRATION_PALETTE.length]!,
        rotation: Math.random() * Math.PI * 2,
        vRotation: (Math.random() - 0.5) * 0.2,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.1 + Math.random() * 0.16,
        shape: i % 4 === 0 ? "dot" : "ribbon",
      }
    },
  )

  let rafId: number | null = null
  let cleanedUp = false
  let startTime: number | null = null
  let prevTime: number | null = null

  const cleanup = () => {
    if (cleanedUp) return
    cleanedUp = true
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    window.removeEventListener("resize", syncCanvasSize)
    canvas.remove()
  }

  window.addEventListener("resize", syncCanvasSize)

  const renderFrame = (timestamp: number) => {
    if (cleanedUp) return
    if (startTime === null) {
      startTime = timestamp
      prevTime = timestamp
    }

    const elapsed = timestamp - startTime
    const dt =
      Math.min(32, Math.max(8, timestamp - (prevTime ?? timestamp))) / 16.667
    prevTime = timestamp

    if (elapsed >= durationMs) {
      cleanup()
      return
    }

    const progress = elapsed / durationMs
    const alpha =
      progress < 0.65 ? 1 : Math.max(0, 1 - (progress - 0.65) / 0.35)

    ctx.clearRect(0, 0, width, height)
    ctx.globalAlpha = alpha

    for (const p of particles) {
      p.vx *= Math.pow(0.985, dt)
      p.vy = p.vy * Math.pow(0.99, dt) + 0.24 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.rotation += p.vRotation * dt
      p.tilt += p.vTilt * dt

      if (p.y > height + 24) continue

      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rotation)
      ctx.fillStyle = p.color

      if (p.shape === "dot") {
        ctx.beginPath()
        ctx.arc(0, 0, p.size * 0.38, 0, Math.PI * 2)
        ctx.fill()
      } else {
        const scaleY = Math.max(0.25, Math.abs(Math.cos(p.tilt)))
        ctx.scale(1, scaleY)
        ctx.fillRect(-p.size / 2, -p.height / 2, p.size, p.height)
      }
      ctx.restore()
    }

    rafId = window.requestAnimationFrame(renderFrame)
  }

  rafId = window.requestAnimationFrame(renderFrame)
  return cleanup
}

export function celebrateSubmissionIfEligible(
  input:
    | Omit<
        ScriptCelebrationDecisionInput,
        "celebratedIds" | "prefersReducedMotion"
      >
    | Omit<
        LiveVerifyCelebrationDecisionInput,
        "celebratedIds" | "prefersReducedMotion"
      >,
): (() => void) | null {
  const prefersReducedMotion = isReducedMotionPreferred()
  const eligible = shouldTriggerCelebration({
    ...input,
    celebratedIds: celebratedSubmissionIds,
    prefersReducedMotion,
  })

  if (!eligible) return null

  markSubmissionCelebrated(input.submissionId)
  return triggerSolveCelebration()
}
