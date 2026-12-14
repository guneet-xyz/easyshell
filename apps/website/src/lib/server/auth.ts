import crypto from "node:crypto"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { anonymous, magicLink } from "better-auth/plugins"
import { and, count, eq, sql } from "drizzle-orm"
import { headers } from "next/headers"

import {
  accounts,
  bookmarks,
  examAttempts,
  images,
  lower,
  sessions,
  submissions,
  terminalSessions,
  userDailyActivity,
  userHintReveals,
  users,
  verification,
} from "@easyshell/db/schema"

import { db } from "@/db"
import { env } from "@/env"
import { sendEmail } from "@/lib/server/email"
import {
  AUTH_IP_ADDRESS_HEADERS,
  checkAndRecordAnonymousSignInIpRateLimit,
  checkAndRecordMagicLinkRateLimit,
  parseTrustedProxies,
  resolveClientIp,
} from "@/lib/server/rate-limit"
import { recordServerTelemetryEvent } from "@/lib/server/telemetry"

// =============================== Helper Utilities ===============================

/**
 * Determine if the username is valid.
 * By default, also checks for uniqueness. Set checkUnique=false to disable this behavior.
 */
export async function isUsernameValid({
  username,
  checkUnique,
}: {
  username: string
  checkUnique: boolean
}): Promise<
  | { valid: true }
  | {
      valid: false
      error: "too-short" | "too-long" | "invalid-characters" | "already-exists"
    }
> {
  if (username.length > 20) return { valid: false, error: "too-long" }
  if (username.length < 3) return { valid: false, error: "too-short" }
  if (!/^[a-zA-Z\d][a-zA-Z\d_-]*[a-zA-Z\d]$/.test(username))
    return { valid: false, error: "invalid-characters" }

  if (checkUnique) {
    const exists = (
      await db
        .select({ userId: users.id })
        .from(users)
        .where(eq(lower(users.username), username.toLowerCase()))
        .limit(1)
    )[0]
    if (exists !== undefined) return { valid: false, error: "already-exists" }
  }

  return { valid: true }
}

export async function isNameValid(
  name: string,
): Promise<{ valid: true } | { valid: false; error: string }> {
  if (name.length === 0) return { valid: false, error: "empty" }
  if (name !== name.trim())
    return { valid: false, error: "leading or trailing whitespace" }
  return { valid: true }
}

function buildGuestUsernameCandidate(userId: string): string {
  const cleaned = userId
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase()
    .slice(0, 8)
  const suffix =
    cleaned.length >= 4 ? cleaned : crypto.randomBytes(4).toString("hex")
  return `guest-${suffix}`
}

/**
 * Generates a valid username from an existing username that might be invalid.
 * It also checks for uniqueness, i.e. if the name already exists, a unique suffix is added.
 */
async function generateValidUsername(
  username: string,
  options?: { isAnonymous?: boolean },
): Promise<string> {
  let newUsername = ""
  for (const char of username) {
    if (/[a-zA-Z0-9_-]/.test(char)) {
      newUsername += char
    } else if (char === " ") {
      newUsername += "_"
    } else {
      newUsername += "-"
    }
  }
  newUsername = newUsername.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "")
  if (newUsername.length > 16) {
    newUsername = newUsername.slice(0, 16).replace(/[^a-zA-Z0-9]+$/g, "")
  }

  let suffix = 0
  const loop_limit = 10
  let loop_iter = 0

  while (true) {
    loop_iter++
    if (loop_iter > loop_limit) {
      throw new Error("loop limit exceeded")
    }
    const newUsernameWithSuffix = newUsername + (suffix > 0 ? `-${suffix}` : "")
    const exists = await isUsernameValid({
      username: newUsernameWithSuffix,
      checkUnique: true,
    })
    if (exists.valid) {
      newUsername = newUsernameWithSuffix
      break
    }

    if (exists.error === "already-exists") {
      if (options?.isAnonymous && suffix >= 3) {
        newUsername = `guest-${crypto.randomBytes(4).toString("hex")}`
        suffix = 0
      } else {
        suffix++
      }
    } else {
      newUsername = options?.isAnonymous
        ? `guest-${crypto.randomBytes(4).toString("hex")}`
        : await generateAnonymousName()
      suffix = 0
    }
  }

  return newUsername
}

async function generateAnonymousName(): Promise<string> {
  const suffix =
    (
      await db
        .select({
          count: count(),
        })
        .from(users)
    )[0]!.count + 1
  const name = `user-${suffix}`
  return name
}

function isSyntheticGuestName(name: string | null | undefined): boolean {
  if (!name) return true
  const trimmed = name.trim()
  if (trimmed.length === 0) return true
  if (trimmed.toLowerCase() === "anonymous") return true
  if (/^temp-[a-zA-Z0-9_-]+$/i.test(trimmed)) return true
  return false
}

/**
 * Attempts to fix missing fields for user. Safe to use on a good user.
 */
export async function fixUser(userId: string) {
  const user = (
    await db.select().from(users).where(eq(users.id, userId)).limit(1)
  )[0]!

  const isAnonymous = Boolean(user.isAnonymous)

  let name: string
  if (isAnonymous) {
    if (
      !isSyntheticGuestName(user.name) &&
      (await isNameValid(user.name!)).valid
    ) {
      name = user.name!
    } else {
      name = "Guest"
    }
  } else {
    // Magic-link sign-up leaves the name empty; start from the email local part.
    const emailLocal = (user.email ?? "").split("@")[0] ?? ""
    name = user.name || emailLocal
    const validName = await isNameValid(name)
    if (!validName.valid) {
      name = await generateAnonymousName()
    }
  }

  let username = user.username
  const validUsername =
    username !== null &&
    (await isUsernameValid({ username: username, checkUnique: false })).valid
  if (!validUsername) {
    const candidate = isAnonymous ? buildGuestUsernameCandidate(user.id) : name
    username = await generateValidUsername(candidate, { isAnonymous })
  }

  if (username !== user.username || name !== user.name) {
    await db
      .update(users)
      .set({
        name: name,
        username: username,
      })
      .where(eq(users.id, user.id))
  }

  return {
    id: user.id,
    email: user.email,
    name: name,
    username: username!,
    image: user.image ?? undefined,
    joinedAt: user.joinedAt,
    isAnonymous,
  }
}

/**
 * Transfers all guest progress rows from an anonymous user to the signed-in
 * user account, handling composite primary-key conflicts safely and merging
 * daily activity counts before Better Auth deletes the anonymous user row.
 */
export async function linkAnonymousAccountData(
  {
    anonymousUserId,
    newUserId,
  }: {
    anonymousUserId: string
    newUserId: string
  },
  executor: Pick<typeof db, "transaction"> = db,
): Promise<void> {
  if (!anonymousUserId || !newUserId || anonymousUserId === newUserId) return

  await executor.transaction(async (tx) => {
    await tx
      .update(terminalSessions)
      .set({ userId: newUserId })
      .where(eq(terminalSessions.userId, anonymousUserId))

    await tx
      .update(submissions)
      .set({ userId: newUserId })
      .where(eq(submissions.userId, anonymousUserId))

    await tx
      .update(examAttempts)
      .set({ userId: newUserId })
      .where(eq(examAttempts.userId, anonymousUserId))

    const anonBookmarks = await tx
      .select({ problemId: bookmarks.problemId })
      .from(bookmarks)
      .where(eq(bookmarks.userId, anonymousUserId))
    if (anonBookmarks.length > 0) {
      await tx
        .insert(bookmarks)
        .values(
          anonBookmarks.map((b) => ({
            userId: newUserId,
            problemId: b.problemId,
          })),
        )
        .onConflictDoNothing()
      await tx.delete(bookmarks).where(eq(bookmarks.userId, anonymousUserId))
    }

    const anonHints = await tx
      .select({
        problemId: userHintReveals.problemId,
        hintIndex: userHintReveals.hintIndex,
        revealedAt: userHintReveals.revealedAt,
      })
      .from(userHintReveals)
      .where(eq(userHintReveals.userId, anonymousUserId))
    if (anonHints.length > 0) {
      await tx
        .insert(userHintReveals)
        .values(
          anonHints.map((h) => ({
            userId: newUserId,
            problemId: h.problemId,
            hintIndex: h.hintIndex,
            revealedAt: h.revealedAt,
          })),
        )
        .onConflictDoNothing()
      await tx
        .delete(userHintReveals)
        .where(eq(userHintReveals.userId, anonymousUserId))
    }

    const anonActivity = await tx
      .select({
        activityDate: userDailyActivity.activityDate,
        solvesCount: userDailyActivity.solvesCount,
        updatedAt: userDailyActivity.updatedAt,
      })
      .from(userDailyActivity)
      .where(eq(userDailyActivity.userId, anonymousUserId))
    if (anonActivity.length > 0) {
      await tx
        .insert(userDailyActivity)
        .values(
          anonActivity.map((a) => ({
            userId: newUserId,
            activityDate: a.activityDate,
            solvesCount: a.solvesCount,
            updatedAt: a.updatedAt,
          })),
        )
        .onConflictDoUpdate({
          target: [userDailyActivity.userId, userDailyActivity.activityDate],
          set: {
            solvesCount: sql`${userDailyActivity.solvesCount} + excluded.solves_count`,
            updatedAt: new Date(),
          },
        })
      await tx
        .delete(userDailyActivity)
        .where(eq(userDailyActivity.userId, anonymousUserId))
    }
  })
}

/**
 * Get user by id. User will be fixed if necessary.
 */
export async function getUserById(userId: string) {
  const user = (
    await db
      .select({
        id: users.id,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
  )[0]

  if (!user) return null

  const fixedUser = await fixUser(user.id)
  return fixedUser
}

/**
 * Get user by username. User will be fixed if necessary.
 */
export async function getUserByUsername(username: string) {
  const user = (
    await db
      .select({
        id: users.id,
      })
      .from(users)
      .where(eq(lower(users.username), username.toLowerCase()))
      .limit(1)
  )[0]

  if (!user) return null

  const fixedUser = await fixUser(user.id)
  return fixedUser
}

// ================================ Auth Configuration ===============================

export type SocialProvider = "github" | "discord" | "google"

function oauth(clientId?: string, clientSecret?: string) {
  return clientId && clientSecret ? { clientId, clientSecret } : undefined
}

// Each provider is enabled only when both its client ID and secret are set.
const socialProviders = {
  github: oauth(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET),
  discord: oauth(env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET),
  google: oauth(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET),
}

/** Sign-in methods that are configured, for rendering login/settings UI. */
export function getLoginMethods() {
  return {
    social: (Object.keys(socialProviders) as SocialProvider[]).filter(
      (provider) => socialProviders[provider] !== undefined,
    ),
    email: !!env.EMAIL_FROM,
  }
}

function escapeHtml(text: string) {
  return text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  )
}

const LOCAL_AVATAR_PATH_PATTERN =
  /^\/images\/([a-zA-Z0-9_-]+\.(?:jpe?g|png|gif|webp))$/i

/**
 * Extracts a safe local avatar filename from a `/images/<name>` path, or
 * returns `null` for external URLs, protocol-relative URLs, data/javascript
 * URIs, traversal segments, query strings, fragments, or unsupported formats.
 */
export function extractSafeLocalAvatarImageName(image: string): string | null {
  const match = LOCAL_AVATAR_PATH_PATTERN.exec(image)
  return match?.[1] ?? null
}

/**
 * Validates user-supplied `image` fields on Better Auth endpoints
 * (`/update-user`, `/sign-up/email`) so callers cannot inject arbitrary
 * external URLs that leak profile-viewer IPs.
 */
export async function validateUserAvatarImageInput({
  image,
  userId,
  allowOwnedLocalImage,
}: {
  image: unknown
  userId?: string | null
  allowOwnedLocalImage: boolean
}): Promise<{ normalizedImage?: null }> {
  if (image === undefined) return {}
  if (image === null || image === "") {
    return image === "" ? { normalizedImage: null } : {}
  }
  if (typeof image !== "string") {
    throw new APIError("BAD_REQUEST", {
      message: "Profile image must be a valid uploaded avatar.",
    })
  }
  if (!allowOwnedLocalImage || !userId) {
    throw new APIError("BAD_REQUEST", {
      message: "Arbitrary profile image URLs are not allowed.",
    })
  }

  const imageName = extractSafeLocalAvatarImageName(image)
  if (!imageName) {
    throw new APIError("BAD_REQUEST", {
      message: "Profile image must be an uploaded avatar.",
    })
  }

  const ownedImage = (
    await db
      .select({ id: images.id })
      .from(images)
      .where(and(eq(images.name, imageName), eq(images.uploadedBy, userId)))
      .limit(1)
  )[0]

  if (!ownedImage) {
    throw new APIError("BAD_REQUEST", {
      message:
        "Profile image must be an uploaded avatar owned by your account.",
    })
  }

  return {}
}

export function createAuthServer() {
  const trustedProxies = parseTrustedProxies(env.TRUSTED_PROXIES)

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification,
      },
    }),
    advanced: {
      ipAddress:
        trustedProxies.length > 0
          ? {
              ipAddressHeaders: [...AUTH_IP_ADDRESS_HEADERS],
              trustedProxies,
            }
          : {
              // Never trust spoofable forwarded IP headers unless TRUSTED_PROXIES is configured.
              ipAddressHeaders: [],
            },
    },
    user: {
      // easyshell_user keeps its existing joined_at column as createdAt.
      fields: { createdAt: "joinedAt" },
      additionalFields: {
        username: { type: "string", required: false, input: false },
      },
    },
    socialProviders: Object.fromEntries(
      Object.entries(socialProviders).filter(
        ([, value]) => value !== undefined,
      ),
    ),
    plugins: [
      anonymous({
        emailDomainName: "easyshell.invalid",
        generateName: async (ctx) => {
          const ip = resolveClientIp(ctx?.headers ?? ctx?.request?.headers, {
            ipAddressHeaders: AUTH_IP_ADDRESS_HEADERS,
            trustedProxies,
          })
          const rateLimit = await checkAndRecordAnonymousSignInIpRateLimit(ip)
          if (!rateLimit.allowed) {
            throw new APIError("TOO_MANY_REQUESTS", {
              message: rateLimit.message,
            })
          }
          return "Guest"
        },
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          await linkAnonymousAccountData({
            anonymousUserId: anonymousUser.user.id,
            newUserId: newUser.user.id,
          })
          try {
            await recordServerTelemetryEvent({
              userId: newUser.user.id,
              eventName: "auth.guest_to_registered",
              route: "/login",
            })
          } catch {
            // Non-fatal: telemetry errors must never break authentication.
          }
        },
      }),
      ...(env.EMAIL_FROM
        ? [
            magicLink({
              expiresIn: 60 * 10,
              storeToken: "hashed",
              sendMagicLink: async ({ email, url }, ctx) => {
                const ip = resolveClientIp(
                  ctx?.headers ?? ctx?.request?.headers,
                  {
                    ipAddressHeaders: AUTH_IP_ADDRESS_HEADERS,
                    trustedProxies,
                  },
                )
                const rateLimit = await checkAndRecordMagicLinkRateLimit({
                  email,
                  ip,
                })
                if (!rateLimit.allowed) {
                  throw new APIError("TOO_MANY_REQUESTS", {
                    message: rateLimit.message,
                  })
                }
                await sendEmail({
                  to: email,
                  subject: "Sign in to easyshell",
                  text: `Sign in to easyshell.sh with this link (valid for 10 minutes):\n\n${url}\n\nIf you did not request this, you can ignore this email.`,
                  html: `<p>Sign in to easyshell.sh with the link below. It is valid for 10 minutes.</p><p><a href="${escapeHtml(url)}">Sign in to easyshell</a></p><p>If you did not request this, you can ignore this email.</p>`,
                })
              },
            }),
          ]
        : []),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            // Defense-in-depth: block user-supplied image URLs if email sign-up
            // is ever enabled, while preserving OAuth provider avatars.
            if (ctx?.path === "/sign-up/email") {
              const result = await validateUserAvatarImageInput({
                image: user.image,
                allowOwnedLocalImage: false,
              })
              if ("normalizedImage" in result) {
                return { data: { ...user, image: result.normalizedImage } }
              }
            }
          },
          // Give new users a valid display name and unique username.
          after: async (user) => {
            const fixedUser = await fixUser(user.id)
            if (!fixedUser.isAnonymous) {
              try {
                await recordServerTelemetryEvent({
                  userId: fixedUser.id,
                  eventName: "auth.signup",
                  route: "/login",
                })
              } catch {
                // Non-fatal: telemetry errors must never break authentication.
              }
            }
          },
        },
        update: {
          before: async (user, ctx) => {
            // Restrict user-initiated /update-user image changes so callers
            // cannot inject external URLs that leak profile-viewer IPs, while
            // keeping OAuth callbacks and direct Drizzle updates (setUserImage)
            // untouched.
            if (ctx?.path === "/update-user") {
              const result = await validateUserAvatarImageInput({
                image: user.image,
                userId: ctx.context?.session?.user?.id,
                allowOwnedLocalImage: true,
              })
              if ("normalizedImage" in result) {
                return { data: { ...user, image: result.normalizedImage } }
              }
            }
          },
        },
      },
    },
  })
}

// Created on first use: the secret and URL are runtime settings, not
// available while Next builds pages.
let authServerInstance: ReturnType<typeof createAuthServer> | undefined
export function getAuthServer() {
  authServerInstance ??= createAuthServer()
  return authServerInstance
}

export type Session = {
  user: {
    id: string
    name: string
    username: string
    image?: string
    isAnonymous: boolean
  }
}

/** The signed-in user's session, with name/username repaired if needed. */
export async function auth(): Promise<Session | null> {
  const session = await getAuthServer().api.getSession({
    headers: await headers(),
  })
  if (!session) return null
  const sessionUser = session.user as typeof session.user & {
    username?: string | null
    isAnonymous?: boolean | null
  }
  let user = {
    id: sessionUser.id,
    name: sessionUser.name,
    username: sessionUser.username ?? "",
    image: sessionUser.image ?? undefined,
    isAnonymous: Boolean(sessionUser.isAnonymous),
  }
  if (
    !(await isNameValid(user.name)).valid ||
    !(await isUsernameValid({ username: user.username, checkUnique: false }))
      .valid
  ) {
    user = await fixUser(user.id)
  }
  return {
    user: {
      id: user.id,
      name: user.name,
      username: user.username,
      image: user.image,
      isAnonymous: user.isAnonymous,
    },
  }
}
