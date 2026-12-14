import { Footer } from "@/components/footer"

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center gap-8">
      <section className="relative isolate w-full overflow-hidden border-b border-neutral-200/80 bg-card/60 p-10 lg:p-10 dark:border-neutral-800/80 dark:bg-emerald-950">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,rgba(16,185,129,0.14),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(34,197,94,0.08),transparent_50%)] dark:hidden"
        />
        <h1 className="text-center font-clash-display text-3xl font-bold lg:text-6xl dark:text-emerald-100">
          Browse Problems
        </h1>
      </section>
      <div className="mb-auto w-[85%] min-w-80">{children}</div>
      <Footer />
    </div>
  )
}
