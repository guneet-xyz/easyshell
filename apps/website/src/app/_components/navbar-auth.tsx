"use client"

import { ChevronDown, LogOut, Settings, User as UserIcon } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { DrawerClose } from "@/components/ui/drawer"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { authClient } from "@/lib/auth-client"

function DrawerLinkWrapper({
  drawer,
  children,
}: {
  drawer?: boolean
  children: ReactNode
}) {
  if (drawer) return <DrawerClose asChild>{children}</DrawerClose>
  return <>{children}</>
}

export function NavbarAuth({ drawer = false }: { drawer?: boolean }) {
  const { data: session, isPending } = authClient.useSession()

  if (isPending) {
    return (
      <div
        className={
          drawer
            ? "h-10 w-full animate-pulse rounded-md bg-neutral-200 dark:bg-neutral-800"
            : "h-8 w-20 animate-pulse rounded-md bg-neutral-200 dark:bg-neutral-800"
        }
        aria-hidden="true"
      />
    )
  }

  const user = session?.user
  const isAnonymous = Boolean(
    (user as { isAnonymous?: boolean | null } | undefined)?.isAnonymous,
  )

  if (!user || isAnonymous) {
    if (drawer) {
      return (
        <div className="flex w-full flex-col gap-2">
          {isAnonymous ? (
            <div className="flex items-center justify-center gap-1.5 rounded-md border border-amber-300/70 bg-amber-50/80 px-3 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <span
                className="size-1.5 rounded-full bg-amber-500"
                aria-hidden="true"
              />
              <span>Guest session</span>
            </div>
          ) : null}
          <DrawerLinkWrapper drawer>
            <Button asChild size="default" className="h-10 w-full rounded-md">
              <Link href="/login" prefetch={true} aria-label="Sign in">
                Sign in
              </Link>
            </Button>
          </DrawerLinkWrapper>
        </div>
      )
    }

    return (
      <div className="flex items-center gap-2">
        {isAnonymous ? (
          <span
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-amber-300/80 bg-amber-50 px-2.5 text-xs font-medium whitespace-nowrap text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
            title="Guest session — sign in to save your progress"
          >
            <span
              className="size-1.5 rounded-full bg-amber-500"
              aria-hidden="true"
            />
            <span>Guest</span>
          </span>
        ) : null}
        <Button
          asChild
          size="sm"
          className="h-8 rounded-md px-3 text-sm font-medium"
        >
          <Link href="/login" prefetch={true} aria-label="Sign in">
            Sign in
          </Link>
        </Button>
      </div>
    )
  }

  const rawUsername = (user as { username?: string | null }).username?.trim()
  const username = rawUsername && rawUsername.length > 0 ? rawUsername : null
  const displayLabel =
    username ?? user.name ?? user.email?.split("@")[0] ?? "Account"
  const fallbackInitial = displayLabel.charAt(0).toUpperCase() || "U"

  if (drawer) {
    return (
      <div className="flex w-full flex-col gap-2">
        {username ? (
          <DrawerLinkWrapper drawer>
            <Button
              asChild
              variant="outline"
              className="h-10 w-full gap-2 rounded-md border-neutral-200/80 dark:border-neutral-800"
            >
              <Link
                href={`/profile/${username}`}
                prefetch={true}
                aria-label="User Profile"
              >
                <Avatar className="size-5">
                  <AvatarImage src={user.image ?? ""} alt={displayLabel} />
                  <AvatarFallback className="text-[11px] font-medium">
                    {fallbackInitial}
                  </AvatarFallback>
                </Avatar>
                <span className="truncate">{displayLabel}</span>
              </Link>
            </Button>
          </DrawerLinkWrapper>
        ) : null}
        <DrawerLinkWrapper drawer>
          <Button
            asChild
            variant="outline"
            className="h-10 w-full gap-2 rounded-md border-neutral-200/80 dark:border-neutral-800"
          >
            <Link href="/settings" prefetch={true} aria-label="Settings">
              <Settings className="size-4" aria-hidden="true" />
              <span>Settings</span>
            </Link>
          </Button>
        </DrawerLinkWrapper>
        <DrawerLinkWrapper drawer>
          <Button
            asChild
            variant="destructive"
            className="h-10 w-full gap-2 rounded-md"
          >
            <Link href="/logout" prefetch={true} aria-label="Sign out">
              <LogOut className="size-4" aria-hidden="true" />
              <span>Sign out</span>
            </Link>
          </Button>
        </DrawerLinkWrapper>
      </div>
    )
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-2 rounded-md border-neutral-200/80 bg-transparent px-2 text-sm font-medium text-neutral-800 hover:bg-neutral-100 hover:text-neutral-950 dark:border-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white"
          aria-label="Account menu"
        >
          <Avatar className="size-5">
            <AvatarImage src={user.image ?? ""} alt={displayLabel} />
            <AvatarFallback className="text-[11px] font-medium">
              {fallbackInitial}
            </AvatarFallback>
          </Avatar>
          <span className="hidden max-w-28 truncate lg:inline">
            {displayLabel}
          </span>
          <ChevronDown
            className="size-3.5 shrink-0 text-neutral-500 dark:text-neutral-400"
            aria-hidden="true"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-2">
        <div className="px-2 py-1.5">
          <div className="truncate text-sm font-medium">
            {user.name || displayLabel}
          </div>
          {username ? (
            <div className="truncate font-geist-mono text-xs text-neutral-500 dark:text-neutral-400">
              @{username}
            </div>
          ) : null}
        </div>
        <Separator className="my-1" />
        <div className="flex flex-col gap-1">
          {username ? (
            <Link
              href={`/profile/${username}`}
              prefetch={true}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <UserIcon className="size-4" aria-hidden="true" />
              <span>Profile</span>
            </Link>
          ) : null}
          <Link
            href="/settings"
            prefetch={true}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Settings className="size-4" aria-hidden="true" />
            <span>Settings</span>
          </Link>
          <Separator className="my-1" />
          <Link
            href="/logout"
            prefetch={true}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
          >
            <LogOut className="size-4" aria-hidden="true" />
            <span>Sign out</span>
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  )
}
