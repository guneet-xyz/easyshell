"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { DrawerClose } from "@/components/ui/drawer"
import { cn } from "@/lib/utils"

export const NAV_LINKS = [
  { name: "Browse", href: "/browse" },
  { name: "Series", href: "/series" },
  { name: "Tracks", href: "/tracks" },
  { name: "Exams", href: "/exams" },
  { name: "Wiki", href: "/wiki" },
] as const

export function isNavLinkActive(
  pathname: string | null | undefined,
  href: string,
): boolean {
  if (!pathname) return false
  const normalizedPath =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname
  const normalizedHref =
    href.length > 1 && href.endsWith("/") ? href.slice(0, -1) : href

  return (
    normalizedPath === normalizedHref ||
    normalizedPath.startsWith(`${normalizedHref}/`)
  )
}

export function NavbarLinks({
  variant = "desktop",
}: {
  variant?: "desktop" | "drawer"
}) {
  const pathname = usePathname()

  if (variant === "drawer") {
    return (
      <div className="flex w-full flex-col gap-2">
        {NAV_LINKS.map((item) => {
          const active = isNavLinkActive(pathname, item.href)
          return (
            <DrawerClose asChild key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex items-center justify-between rounded-md border px-4 py-2.5 transition-colors",
                  active
                    ? "border-neutral-300 bg-neutral-100/90 dark:border-neutral-700 dark:bg-neutral-800/90"
                    : "border-neutral-200/80 hover:bg-neutral-100/70 dark:border-neutral-800 dark:hover:bg-neutral-800/70",
                )}
                prefetch={true}
              >
                <div
                  className={cn(
                    "font-medium transition-colors",
                    active
                      ? "text-neutral-950 dark:text-white"
                      : "text-neutral-700 group-hover:text-neutral-950 dark:text-neutral-300 dark:group-hover:text-white",
                  )}
                >
                  {item.name}
                </div>
                <div
                  className={cn(
                    "font-geist-mono text-xs transition-colors",
                    active
                      ? "text-neutral-600 dark:text-neutral-300"
                      : "text-neutral-400 group-hover:text-neutral-500 dark:text-neutral-500 dark:group-hover:text-neutral-400",
                  )}
                >
                  {item.href}
                </div>
              </Link>
            </DrawerClose>
          )
        })}
      </div>
    )
  }

  return (
    <nav
      aria-label="Main navigation"
      className="hidden items-center gap-1 md:flex lg:gap-1.5"
    >
      {NAV_LINKS.map((item) => {
        const active = isNavLinkActive(pathname, item.href)
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center rounded-md px-2 text-sm font-medium whitespace-nowrap transition-colors lg:px-2.5",
              active
                ? "bg-neutral-100 text-neutral-950 dark:bg-neutral-800/90 dark:text-white"
                : "text-neutral-600 hover:bg-neutral-100/70 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800/60 dark:hover:text-white",
            )}
            prefetch={true}
          >
            {item.name}
          </Link>
        )
      })}
    </nav>
  )
}
