"use client"

import {
  Camera,
  Check,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { authClient } from "@/lib/auth-client"
import {
  hasProfileChanges,
  resolvePostSaveNavigation,
  type ProfileFormSnapshot,
} from "@/lib/profile-editor"
import {
  ALLOWED_AVATAR_MIME_TYPES,
  getAvatarInitials,
  validateAvatarFile,
  validateDisplayNameLocal,
  validateUsernameLocal,
} from "@/lib/profile-validation"
import { changeName } from "@/lib/server/actions/change-name"
import { changeUsername } from "@/lib/server/actions/change-username"
import { checkUsernameAvailability } from "@/lib/server/actions/check-username"
import { removeUserImage, setUserImage } from "@/lib/server/actions/set-image"
import { cn } from "@/lib/utils"

type UsernameCheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "available"; message: string }
  | { status: "unavailable"; message: string }

export interface ProfileEditorFormProps {
  initialName: string
  initialUsername: string
  initialImage?: string | null
  mode: "settings" | "profile"
  onSuccess?: (updated: ProfileFormSnapshot) => void
  onCancel?: () => void
}

export function ProfileEditorForm({
  initialName,
  initialUsername,
  initialImage = null,
  mode,
  onSuccess,
  onCancel,
}: ProfileEditorFormProps) {
  const router = useRouter()
  const { refetch: refetchSession } = authClient.useSession()

  const avatarInputId = useId()
  const nameInputId = useId()
  const nameErrorId = useId()
  const usernameInputId = useId()
  const usernameStatusId = useId()

  const fileInputRef = useRef<HTMLInputElement>(null)
  const availabilityRequestIdRef = useRef(0)

  const [baseline, setBaseline] = useState<ProfileFormSnapshot>({
    name: initialName,
    username: initialUsername,
    image: initialImage ?? null,
  })
  const [name, setName] = useState(initialName)
  const [username, setUsername] = useState(initialUsername)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [removeAvatar, setRemoveAvatar] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [usernameCheck, setUsernameCheck] = useState<UsernameCheckState>({
    status: "idle",
  })

  // Sync baseline if parent server props update (e.g. after router.refresh()).
  useEffect(() => {
    setBaseline({
      name: initialName,
      username: initialUsername,
      image: initialImage ?? null,
    })
  }, [initialName, initialUsername, initialImage])

  // Create and reliably revoke object URLs for selected avatar previews.
  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null)
      return
    }
    const objectUrl = URL.createObjectURL(selectedFile)
    setPreviewUrl(objectUrl)
    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [selectedFile])

  const nameValidation = validateDisplayNameLocal(name)
  const usernameValidation = validateUsernameLocal(username)
  const usernameChangedCaseInsensitive =
    username.toLowerCase() !== baseline.username.toLowerCase()

  // Debounced username availability check when the handle changes.
  useEffect(() => {
    if (!usernameValidation.valid || !usernameChangedCaseInsensitive) {
      availabilityRequestIdRef.current++
      setUsernameCheck({ status: "idle" })
      return
    }

    const requestId = ++availabilityRequestIdRef.current
    setUsernameCheck({ status: "checking" })

    const timer = window.setTimeout(async () => {
      try {
        const result = await checkUsernameAvailability(username)
        if (availabilityRequestIdRef.current !== requestId) return

        if (result.available) {
          setUsernameCheck({ status: "available", message: result.message })
        } else {
          setUsernameCheck({ status: "unavailable", message: result.message })
        }
      } catch {
        if (availabilityRequestIdRef.current !== requestId) return
        setUsernameCheck({ status: "idle" })
      }
    }, 350)

    return () => {
      window.clearTimeout(timer)
    }
  }, [username, usernameValidation.valid, usernameChangedCaseInsensitive])

  const hasChanges = hasProfileChanges(baseline, {
    name,
    username,
    selectedFile,
    removeAvatar,
  })

  const activeImageSrc =
    previewUrl ?? (removeAvatar ? "" : (baseline.image ?? ""))
  const hasVisibleAvatar = Boolean(activeImageSrc)
  const initials = getAvatarInitials(name, username)

  const canSubmit =
    hasChanges &&
    !submitting &&
    nameValidation.valid &&
    usernameValidation.valid &&
    usernameCheck.status !== "checking" &&
    usernameCheck.status !== "unavailable"

  function handleFileChange(file: File | undefined) {
    setAvatarError(null)
    if (!file) return

    const validation = validateAvatarFile(file)
    if (!validation.valid) {
      setAvatarError(validation.message)
      toast.error(validation.message)
      if (fileInputRef.current) {
        fileInputRef.current.value = ""
      }
      return
    }

    setSelectedFile(file)
    setRemoveAvatar(false)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  function handleRemoveAvatar() {
    setAvatarError(null)
    setSelectedFile(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
    if (baseline.image !== null) {
      setRemoveAvatar(true)
    }
  }

  function handleReset() {
    setName(baseline.name)
    setUsername(baseline.username)
    setSelectedFile(null)
    setRemoveAvatar(false)
    setAvatarError(null)
    setUsernameCheck({ status: "idle" })
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return

    setSubmitting(true)
    setAvatarError(null)

    const previousUsername = baseline.username
    let nextName = baseline.name
    let nextUsername = baseline.username
    let nextImage = baseline.image
    let allSucceeded = true
    let anySucceeded = false

    try {
      if (name !== baseline.name) {
        const resp = await changeName(name)
        if (resp.success) {
          nextName = resp.name ?? name
          anySucceeded = true
        } else {
          allSucceeded = false
          toast.error("Failed to update display name", {
            description: resp.message,
          })
        }
      }

      if (username !== baseline.username) {
        const resp = await changeUsername(username)
        if (resp.success) {
          nextUsername = resp.username ?? username
          anySucceeded = true
        } else {
          allSucceeded = false
          setUsernameCheck({ status: "unavailable", message: resp.message })
          toast.error("Failed to update username", {
            description: resp.message,
          })
        }
      }

      if (selectedFile) {
        const resp = await setUserImage(selectedFile)
        if (resp.success) {
          nextImage = resp.imageUrl ?? nextImage
          setSelectedFile(null)
          setRemoveAvatar(false)
          anySucceeded = true
        } else {
          allSucceeded = false
          setAvatarError(resp.message)
          toast.error("Failed to upload profile photo", {
            description: resp.message,
          })
        }
      } else if (removeAvatar && baseline.image !== null) {
        const resp = await removeUserImage()
        if (resp.success) {
          nextImage = null
          setRemoveAvatar(false)
          anySucceeded = true
        } else {
          allSucceeded = false
          setAvatarError(resp.message)
          toast.error("Failed to remove profile photo", {
            description: resp.message,
          })
        }
      }

      const nextSnapshot: ProfileFormSnapshot = {
        name: nextName,
        username: nextUsername,
        image: nextImage,
      }

      if (anySucceeded) {
        setBaseline(nextSnapshot)
        try {
          await refetchSession()
        } catch {
          // Non-fatal: server refresh will still pick up the updated user.
        }
      }

      if (allSucceeded && anySucceeded) {
        toast.success("Profile updated")
        const nav = resolvePostSaveNavigation({
          mode,
          previousUsername,
          nextUsername,
        })
        onSuccess?.(nextSnapshot)
        if (nav.type === "redirect") {
          router.replace(nav.href)
        } else {
          router.refresh()
        }
      } else if (anySucceeded) {
        const nav = resolvePostSaveNavigation({
          mode,
          previousUsername,
          nextUsername,
        })
        if (nav.type === "redirect") {
          router.replace(nav.href)
        } else {
          router.refresh()
        }
      }
    } catch {
      toast.error("Failed to update profile", {
        description: "A network or server error occurred. Please try again.",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {/* Avatar Section */}
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
        <div className="group relative size-20 shrink-0 overflow-hidden rounded-full border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900">
          <Avatar className="size-full transition-all group-hover:brightness-75">
            <AvatarImage
              src={activeImageSrc}
              alt={name || username || "Profile photo"}
              className="object-cover"
            />
            <AvatarFallback className="bg-emerald-500/15 font-clash-display text-xl font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
              {initials}
            </AvatarFallback>
          </Avatar>
          <label
            htmlFor={avatarInputId}
            className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
          >
            <Camera className="size-5 text-white" aria-hidden="true" />
            <span className="sr-only">Upload profile photo</span>
          </label>
          <input
            ref={fileInputRef}
            id={avatarInputId}
            type="file"
            className="sr-only"
            accept={ALLOWED_AVATAR_MIME_TYPES.join(",")}
            disabled={submitting}
            onChange={(e) => handleFileChange(e.target.files?.[0])}
          />
        </div>

        <div className="flex flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => fileInputRef.current?.click()}
              className="gap-1.5"
            >
              <Upload className="size-3.5" aria-hidden="true" />
              {hasVisibleAvatar ? "Change photo" : "Upload photo"}
            </Button>

            {hasVisibleAvatar ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={handleRemoveAvatar}
                className="gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Remove photo
              </Button>
            ) : removeAvatar && baseline.image ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={() => setRemoveAvatar(false)}
                className="gap-1.5 text-neutral-600 dark:text-neutral-400"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Keep current photo
              </Button>
            ) : null}
          </div>

          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            PNG, JPEG, WebP, or GIF · Max 1 MB. Square images (400×400+) look
            best.
          </p>

          {avatarError ? (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {avatarError}
            </p>
          ) : selectedFile ? (
            <p className="font-geist-mono text-xs text-emerald-700 dark:text-emerald-400">
              Ready to upload: {selectedFile.name}
            </p>
          ) : removeAvatar && baseline.image ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Photo will be reset to initials when you save.
            </p>
          ) : null}
        </div>
      </div>

      {/* Name & Username Fields */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor={nameInputId}
            className="block text-sm font-medium text-neutral-900 dark:text-neutral-100"
          >
            Display Name
          </label>
          <div className="relative">
            <Input
              id={nameInputId}
              name="name"
              type="text"
              autoComplete="name"
              value={name}
              disabled={submitting}
              aria-invalid={!nameValidation.valid}
              aria-describedby={nameErrorId}
              placeholder="Your display name"
              className={cn(
                "pr-9",
                !nameValidation.valid &&
                  "border-rose-500 focus-visible:ring-rose-500/30",
              )}
              onChange={(e) => setName(e.target.value)}
            />
            <span
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
              aria-hidden="true"
            >
              {nameValidation.valid ? (
                <Check className="size-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <X className="size-4 text-rose-600 dark:text-rose-400" />
              )}
            </span>
          </div>
          <p
            id={nameErrorId}
            className={cn(
              "text-xs",
              nameValidation.valid
                ? "text-neutral-500 dark:text-neutral-400"
                : "font-medium text-rose-600 dark:text-rose-400",
            )}
          >
            {nameValidation.valid
              ? "Shown on your public profile and account menu."
              : nameValidation.message}
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={usernameInputId}
            className="block text-sm font-medium text-neutral-900 dark:text-neutral-100"
          >
            Username
          </label>
          <div className="relative">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-geist-mono text-sm text-neutral-400"
            >
              @
            </span>
            <Input
              id={usernameInputId}
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              disabled={submitting}
              aria-invalid={
                !usernameValidation.valid ||
                usernameCheck.status === "unavailable"
              }
              aria-describedby={usernameStatusId}
              placeholder="your-handle"
              className={cn(
                "pr-9 pl-7 font-geist-mono",
                (!usernameValidation.valid ||
                  usernameCheck.status === "unavailable") &&
                  "border-rose-500 focus-visible:ring-rose-500/30",
              )}
              onChange={(e) => setUsername(e.target.value)}
            />
            <span
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
              aria-hidden="true"
            >
              {!usernameValidation.valid ||
              usernameCheck.status === "unavailable" ? (
                <X className="size-4 text-rose-600 dark:text-rose-400" />
              ) : usernameCheck.status === "checking" ? (
                <Loader2 className="size-4 animate-spin text-neutral-400" />
              ) : (
                <Check className="size-4 text-emerald-600 dark:text-emerald-400" />
              )}
            </span>
          </div>
          <p
            id={usernameStatusId}
            className={cn(
              "text-xs",
              !usernameValidation.valid ||
                usernameCheck.status === "unavailable"
                ? "font-medium text-rose-600 dark:text-rose-400"
                : usernameCheck.status === "available"
                  ? "font-medium text-emerald-600 dark:text-emerald-400"
                  : "text-neutral-500 dark:text-neutral-400",
            )}
          >
            {!usernameValidation.valid
              ? usernameValidation.message
              : usernameCheck.status === "checking"
                ? "Checking availability..."
                : usernameCheck.status === "available"
                  ? `@${username} is available.`
                  : usernameCheck.status === "unavailable"
                    ? usernameCheck.message
                    : `Profile URL: /profile/${username.toLowerCase()}`}
          </p>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200/80 pt-4 dark:border-neutral-800/80">
        {mode === "profile" && onCancel ? (
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={!hasChanges || submitting}
            onClick={handleReset}
          >
            Undo Changes
          </Button>
        )}

        <Button type="submit" disabled={!canSubmit} className="gap-2">
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Saving...
            </>
          ) : hasChanges ? (
            "Save Changes"
          ) : (
            "Saved"
          )}
        </Button>
      </div>
    </form>
  )
}
