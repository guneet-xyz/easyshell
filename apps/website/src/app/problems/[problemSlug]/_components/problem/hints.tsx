import { BackgroundHeroTexture } from "@/components/backgrounds/hero-texture"
import { Markdown } from "@/components/markdown"
import { auth } from "@/lib/server/auth"
import { getUserRevealedHintsForProblem } from "@/lib/server/daily-activity"
import {
  getProblemHintBody,
  getProblemHintCount,
  getProblemInfo,
} from "@/lib/server/problems"

import { HintsAccordion } from "./hints-accordion"

export function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-4 mt-6 border-t">
      <h2 className="mt-6 mb-2 text-xl font-bold">Hints</h2>
      {children}
    </div>
  )
}

export async function ProblemHints({
  slug,
  isSolved = false,
  isDailyChallenge = false,
}: {
  slug: string
  isSolved?: boolean
  isDailyChallenge?: boolean
}) {
  const hintCount = await getProblemHintCount(slug)
  if (hintCount === 0)
    return (
      <Wrapper>
        <BackgroundHeroTexture className="heropattern-texture-neutral-200 rounded-md border border-neutral-300 bg-neutral-50 py-4 text-center text-neutral-400">
          No hints for this one. Good luck!
        </BackgroundHeroTexture>
      </Wrapper>
    )

  const [problemInfo, session, hints] = await Promise.all([
    getProblemInfo(slug),
    auth(),
    Promise.all(
      Array.from({ length: hintCount }).map(async (_, hint) => {
        return {
          hint: hint + 1,
          node: <Markdown source={await getProblemHintBody(slug, hint + 1)} />,
        }
      }),
    ),
  ])

  const initialRevealedHints = session?.user
    ? await getUserRevealedHintsForProblem(session.user.id, problemInfo.id)
    : []

  hints.sort((a, b) => a.hint - b.hint)

  return (
    <Wrapper>
      <HintsAccordion
        problemId={problemInfo.id}
        problemSlug={slug}
        hints={hints}
        initialRevealedHints={initialRevealedHints}
        isAuthenticated={Boolean(session?.user)}
        userId={session?.user?.id ?? null}
        isSolved={isSolved}
        isDailyChallenge={isDailyChallenge}
      />
    </Wrapper>
  )
}
