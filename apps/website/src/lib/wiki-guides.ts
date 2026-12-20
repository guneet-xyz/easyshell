import type { CertificationTrack } from "@/lib/tracks"

export interface WikiGuidePageInput {
  slug: string
  title: string
  type: "editorial" | "guide"
  lastEdited: Date
}

export interface EnrichedStudyGuide {
  slug: string
  title: string
  lastEdited: Date
  description: string
  weight?: number
  problemCount?: number
  trackSlug?: string
  trackCode?: string
}

export interface StudyGuideTrackGroup {
  key: string
  heading: string
  trackSlug: string | null
  trackCode: string | null
  guides: Array<EnrichedStudyGuide>
}

export function groupStudyGuidesByTrack(
  pages: ReadonlyArray<WikiGuidePageInput>,
  tracks: ReadonlyArray<CertificationTrack>,
  availableProblemSlugs: ReadonlySet<string>,
): Array<StudyGuideTrackGroup> {
  const domainByGuideSlug = new Map<
    string,
    {
      description: string
      weight: number
      problemCount: number
      order: number
      trackSlug: string
      trackCode: string
    }
  >()

  let domainOrder = 0
  for (const track of tracks) {
    for (const domain of track.domains) {
      if (domain.studyGuideSlug) {
        domainByGuideSlug.set(domain.studyGuideSlug, {
          description: domain.description,
          weight: domain.weight,
          problemCount: domain.problemSlugs.filter((slug) =>
            availableProblemSlugs.has(slug),
          ).length,
          order: domainOrder++,
          trackSlug: track.slug,
          trackCode: track.code,
        })
      }
    }
  }

  const enrichedGuides = pages
    .filter((page) => page.type === "guide")
    .map((page) => {
      const domainMeta = domainByGuideSlug.get(page.slug)
      const guide: EnrichedStudyGuide = {
        slug: page.slug,
        title: page.title,
        lastEdited: page.lastEdited,
        description:
          domainMeta?.description ??
          "Linux and Kubernetes command cheat sheets, workflows, and exam-ready reference notes.",
        weight: domainMeta?.weight,
        problemCount: domainMeta?.problemCount,
        trackSlug: domainMeta?.trackSlug,
        trackCode: domainMeta?.trackCode,
      }
      return {
        guide,
        order: domainMeta?.order ?? 999,
      }
    })
    .sort(
      (a, b) => a.order - b.order || a.guide.title.localeCompare(b.guide.title),
    )
    .map((entry) => entry.guide)

  const groups: Array<StudyGuideTrackGroup> = []
  const assignedSlugs = new Set<string>()

  for (const track of tracks) {
    const trackGuides = enrichedGuides.filter(
      (guide) => guide.trackSlug === track.slug,
    )

    if (trackGuides.length > 0) {
      for (const guide of trackGuides) {
        assignedSlugs.add(guide.slug)
      }
      groups.push({
        key: track.slug,
        heading: `${track.code} Study Guides`,
        trackSlug: track.slug,
        trackCode: track.code,
        guides: trackGuides,
      })
    }
  }

  const ungrouped = enrichedGuides.filter(
    (guide) => !assignedSlugs.has(guide.slug),
  )

  if (ungrouped.length > 0) {
    groups.push({
      key: "other",
      heading: "General Study Guides",
      trackSlug: null,
      trackCode: null,
      guides: ungrouped,
    })
  }

  return groups
}
