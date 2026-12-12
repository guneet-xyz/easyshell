"use client"

import { ProfileEditorForm } from "@/components/profile-editor-form"
import { Card, CardContent, CardHeader } from "@/components/ui/card"

export function SettingsNameImage({
  image,
  username,
  name,
}: {
  image?: string
  username: string
  name: string
}) {
  return (
    <Card>
      <CardHeader>
        <h2 className="text-xl font-bold">Your Information</h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Update your display name, handle, and profile photo.
        </p>
      </CardHeader>
      <CardContent>
        <ProfileEditorForm
          initialName={name}
          initialUsername={username}
          initialImage={image ?? null}
          mode="settings"
        />
      </CardContent>
    </Card>
  )
}
