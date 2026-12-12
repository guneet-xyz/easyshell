import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"

import "@/styles/globals.css"

import { GeistMono } from "geist/font/mono"
import { GeistSans } from "geist/font/sans"
import { type Metadata } from "next"
import { ThemeProvider } from "next-themes"

import { getSiteUrl, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/lib/seo"
import { APP_THEMES, DEFAULT_THEME } from "@/lib/theme"

import { Navbar } from "./_components/navbar"
import { ClientSideProviders } from "./client-side-providers"

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: SITE_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  icons: [{ rel: "icon", url: "/favicon.ico" }],
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link
          href="https://api.fontshare.com/v2/css?f[]=clash-display@1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="flex h-screen flex-col font-geist dark:bg-neutral-900">
        <ClientSideProviders>
          <ThemeProvider
            attribute="class"
            defaultTheme={DEFAULT_THEME}
            themes={[...APP_THEMES]}
            enableSystem={false}
          >
            <Toaster />
            <TooltipProvider>
              <Navbar />
              <div className="grow">{children}</div>
            </TooltipProvider>
          </ThemeProvider>
        </ClientSideProviders>
      </body>
    </html>
  )
}
