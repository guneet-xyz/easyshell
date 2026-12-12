import { ProblemListSkeleton } from "./_components/problems"

export default function Loading() {
  return (
    <div className="flex flex-col">
      {/* Daily challenge skeleton */}
      <div className="mb-6 h-24 animate-pulse rounded-2xl border border-neutral-200 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60" />

      {/* Progress / Starter Hub skeleton */}
      <div className="rounded-2xl border border-neutral-200/80 bg-white p-5 sm:p-6 dark:border-neutral-800 dark:bg-neutral-950/75">
        <div className="flex items-center justify-between gap-4">
          <div className="h-6 w-40 animate-pulse rounded-md bg-neutral-200/80 dark:bg-neutral-800" />
          <div className="h-4 w-32 animate-pulse rounded-md bg-neutral-200/70 dark:bg-neutral-800" />
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-12">
          <div className="h-36 animate-pulse rounded-xl bg-neutral-100 lg:col-span-5 dark:bg-neutral-900" />
          <div className="flex flex-col gap-2.5 lg:col-span-7">
            <div className="h-16 animate-pulse rounded-xl bg-neutral-100 dark:bg-neutral-900" />
            <div className="h-16 animate-pulse rounded-xl bg-neutral-100 dark:bg-neutral-900" />
          </div>
        </div>
      </div>

      {/* Up Next strip skeleton */}
      <div className="mt-6">
        <div className="mb-3 h-6 w-36 animate-pulse rounded-md bg-neutral-200/80 dark:bg-neutral-800" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-xl border border-neutral-200/80 bg-neutral-100/70 dark:border-neutral-800 dark:bg-neutral-900/60"
            />
          ))}
        </div>
      </div>

      <div className="mt-8 font-clash-display text-2xl font-semibold">
        Problems
      </div>
      <div className="mb-4 font-clash-display text-neutral-500">
        Browse all problems and filter by tags.
      </div>
      <ProblemListSkeleton />
    </div>
  )
}
