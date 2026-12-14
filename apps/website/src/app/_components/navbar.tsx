import { Menu } from "lucide-react"
import Link from "next/link"

import { DesktopContainer, MobileContainer } from "@/components/media"
import { ReportBugButton } from "@/components/report-bug-button"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"
import { getQuickJumpCatalog } from "@/lib/server/quick-jump"

import { NavbarAuth } from "./navbar-auth"
import { NavbarLinks } from "./navbar-links"
import { QuickJumpProvider, QuickJumpTrigger } from "./quick-jump"
import { ThemeToggle } from "./theme-toggle"

function Logo() {
  return (
    <Link
      className="shrink-0 text-2xl tracking-tight whitespace-nowrap"
      href="/"
      prefetch={true}
    >
      <span className="font-bold">easy</span>
      <span className="font-bold text-emerald-700 dark:text-emerald-400">
        shell
      </span>
    </Link>
  )
}

export async function Navbar() {
  const quickJumpItems = await getQuickJumpCatalog()

  return (
    <QuickJumpProvider items={quickJumpItems}>
      <header className="shrink-0 border-b border-neutral-200/80 bg-background/95 backdrop-blur dark:border-neutral-800/80">
        <div className="flex h-14 items-center gap-4 px-4 sm:px-6 md:gap-3 lg:gap-5 xl:gap-8">
          <Logo />
          <NavbarLinks variant="desktop" />
          <div className="ml-auto flex shrink-0 items-center">
            <DesktopContainer>
              <div className="flex items-center gap-1.5 lg:gap-2">
                <QuickJumpTrigger variant="desktop" />
                <ReportBugButton variant="navbar" />
                <ThemeToggle />
                <div
                  className="mx-0.5 h-4 w-px bg-neutral-200 dark:bg-neutral-800"
                  aria-hidden="true"
                />
                <NavbarAuth />
              </div>
            </DesktopContainer>
            <MobileContainer>
              <div className="flex items-center gap-1.5">
                <QuickJumpTrigger variant="mobile" />
                <NavigationDrawer />
              </div>
            </MobileContainer>
          </div>
        </div>
      </header>
    </QuickJumpProvider>
  )
}

function NavigationDrawer() {
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8 rounded-md border-neutral-200/80 bg-transparent text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
          aria-label="Menu"
        >
          <Menu className="size-4" aria-hidden="true" />
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <NavigationMenu />
      </DrawerContent>
    </Drawer>
  )
}

function NavigationMenu() {
  return (
    <div className="mx-auto w-[90%] pt-4 pb-8">
      <DrawerTitle className="mb-3 text-center font-clash-display text-lg font-medium">
        Navigation
      </DrawerTitle>
      <NavbarLinks variant="drawer" />
      <div className="mt-5 mb-3 text-center font-clash-display text-lg font-medium">
        Account &amp; Appearance
      </div>
      <div className="flex w-full flex-col gap-2">
        <ThemeToggle text />
        <ReportBugButton variant="drawer" />
        <NavbarAuth drawer />
      </div>
    </div>
  )
}
