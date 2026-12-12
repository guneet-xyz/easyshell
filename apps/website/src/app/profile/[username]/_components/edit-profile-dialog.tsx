"use client"

import { Pencil } from "lucide-react"
import { useState } from "react"

import { ProfileEditorForm } from "@/components/profile-editor-form"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

export function EditProfileDialog({
  name,
  username,
  image,
}: {
  name: string
  username: string
  image?: string | null
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5">
          <Pencil className="size-3.5" aria-hidden="true" />
          Edit Profile
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-clash-display text-xl">
            Edit Profile
          </DialogTitle>
          <DialogDescription>
            Update your display name, username handle, or profile photo.
          </DialogDescription>
        </DialogHeader>
        <ProfileEditorForm
          initialName={name}
          initialUsername={username}
          initialImage={image ?? null}
          mode="profile"
          onSuccess={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
