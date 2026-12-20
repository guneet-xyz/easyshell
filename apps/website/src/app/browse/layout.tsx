import { Footer } from "@/components/footer"

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-col items-center gap-5">
      <section className="relative isolate w-full overflow-hidden border-b border-neutral-200/80 bg-card/60 px-4 py-5 sm:px-6 sm:py-6 dark:border-neutral-800/80 dark:bg-emerald-950">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.14),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.08),transparent_50%)] dark:hidden"
        />
        <h1 className="text-center font-clash-display text-2xl font-bold sm:text-3xl lg:text-4xl dark:text-emerald-100">
          Browse Problems
        </h1>
      </section>
      <div className="mb-auto w-full max-w-6xl px-4 sm:px-6">{children}</div>
      <Footer className="mt-8" />
    </div>
  )
}
