import { HamburgerMenuIcon } from "@radix-ui/react-icons"
import Link from "next/link"

import { DesktopContainer, MobileContainer } from "@/components/media"
import { ReportBugButton } from "@/components/report-bug-button"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerTrigger,
} from "@/components/ui/drawer"

import { NavbarAuth } from "./navbar-auth"
import { ThemeToggle } from "./theme-toggle"

function Logo() {
  return (
    <Link className="text-2xl tracking-tight" href="/" prefetch={true}>
      <span className="font-bold">easy</span>
      <span className="font-bold text-green-500">shell</span>
    </Link>
  )
}

export function Navbar() {
  return (
    <header className="shrink-0 border-b border-neutral-200/80 bg-background/95 backdrop-blur dark:border-neutral-800/80">
      <div className="flex h-14 items-center gap-8 px-4 sm:px-6">
        <Logo />
        <nav
          aria-label="Main navigation"
          className="hidden items-center gap-6 md:flex"
        >
          <Link
            href="/browse"
            className="text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
            prefetch={true}
          >
            Browse
          </Link>
          <Link
            href="/tracks"
            className="text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
            prefetch={true}
          >
            Tracks
          </Link>
          <Link
            href="/exams"
            className="text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
            prefetch={true}
          >
            Exams
          </Link>
          <Link
            href="/wiki"
            className="text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
            prefetch={true}
          >
            Wiki
          </Link>
        </nav>
        <div className="ml-auto">
          <DesktopContainer>
            <div className="flex items-center gap-3">
              <ReportBugButton variant="navbar" />
              <ThemeToggle />
              <NavbarAuth />
            </div>
          </DesktopContainer>
          <MobileContainer>
            <NavigationDrawer />
          </MobileContainer>
        </div>
      </div>
    </header>
  )
}

function NavigationDrawer() {
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button variant="outline" className="p-2" aria-label="Menu">
          <HamburgerMenuIcon width="1.5rem" height="1.5rem" />
        </Button>
      </DrawerTrigger>
      <DrawerContent>
        <NavigationMenu />
      </DrawerContent>
    </Drawer>
  )
}

function NavigationMenuItem({ name, href }: { name: string; href: string }) {
  return (
    <DrawerClose asChild>
      <Link
        href={href}
        className="group flex items-center justify-between rounded-md border px-4 py-2.5 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
        prefetch={true}
      >
        <div className="font-medium text-neutral-700 transition-colors group-hover:text-black dark:text-neutral-300 dark:group-hover:text-white">
          {name}
        </div>
        <div className="font-geist-mono text-xs text-neutral-400 group-hover:text-neutral-500 dark:text-neutral-500">
          {href}
        </div>
      </Link>
    </DrawerClose>
  )
}

function NavigationMenu() {
  return (
    <div className="mx-auto w-[90%] pt-4 pb-8">
      <div className="mb-3 text-center font-clash-display text-lg font-medium">
        Navigation
      </div>
      <div className="flex w-full flex-col gap-2">
        <NavigationMenuItem name="Browse" href="/browse" />
        <NavigationMenuItem name="Tracks" href="/tracks" />
        <NavigationMenuItem name="Exams" href="/exams" />
        <NavigationMenuItem name="Wiki" href="/wiki" />
      </div>
      <div className="mt-5 mb-3 text-center font-clash-display text-lg font-medium">
        Account &amp; Appearance
      </div>
      <div className="flex w-full flex-col gap-2">
        <div className="flex justify-center">
          <ThemeToggle text />
        </div>
        <ReportBugButton variant="drawer" />
        <NavbarAuth drawer />
      </div>
    </div>
  )
}
