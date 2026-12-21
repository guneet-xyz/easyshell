import { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { auth, getLoginMethods } from "@/lib/server/auth"
import { getUserProviders } from "@/lib/server/queries"
import { getPathname } from "@/lib/server/utils"

import { SettingsNameImage } from "./_components/name-image"
import {
  PromptSettings,
  PromptSettingsContextProvider,
} from "./_components/prompt-settings"
import {
  ProviderIntegrations,
  SettingsOAuthErrorBanner,
} from "./_components/provider-cards"
import { TerminalFontSelector } from "./_components/terminal-font-selector"
import { ThemeToggle } from "./_components/theme-toggle"

export const metadata: Metadata = {
  title: "easyshell - account settings",
}

export default async function Page() {
  const user = (await auth())?.user
  if (!user || user.isAnonymous) {
    const pathname = await getPathname()
    redirect(`/login?callback=${pathname}`)
  }

  const providers = await getUserProviders(user.id)
  const loginMethods = getLoginMethods()
  const enabledProviders = loginMethods.social
  const canUseEmailSignIn =
    loginMethods.email && Boolean(user.email && user.emailVerified)

  return (
    <div className="min-h-screen p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <SettingsNameImage
          image={user.image}
          username={user.username}
          name={user.name}
        />
        <Card>
          <CardHeader>
            <h2 className="text-xl font-bold">Preferences</h2>
            <p className="text-sm text-gray-500">
              Configure these settings to customize your experience on
              easyshell.
            </p>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-3">
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  Theme
                </p>
                <p className="text-sm text-gray-500">
                  Choose your preferred color palette for EasyShell and the live
                  terminal.
                </p>
              </div>
              <ThemeToggle />
            </div>
            <div className="space-y-3">
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  Terminal Font
                </p>
                <p className="text-sm text-gray-500">
                  Choose your preferred monospace font for the live terminal.
                  Saved in this browser and synced across open tabs.
                </p>
              </div>
              <TerminalFontSelector />
            </div>
            <PromptSettingsContextProvider>
              <PromptSettings />
            </PromptSettingsContextProvider>
          </CardContent>
        </Card>

        {enabledProviders.length > 0 && (
          <Card>
            <CardHeader>
              <h2 className="text-xl font-bold">Integrations</h2>
              <p className="text-sm text-gray-500">
                Connect or disconnect sign-in providers linked to your account.
              </p>
            </CardHeader>
            <CardContent className="space-y-4 pb-8">
              <Suspense fallback={null}>
                <SettingsOAuthErrorBanner />
              </Suspense>
              <ProviderIntegrations
                enabledProviders={enabledProviders}
                providers={providers}
                canUseEmailSignIn={canUseEmailSignIn}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
