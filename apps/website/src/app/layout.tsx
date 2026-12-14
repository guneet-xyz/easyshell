import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"

import "@/styles/globals.css"

import { GeistMono } from "geist/font/mono"
import { GeistSans } from "geist/font/sans"
import { type Metadata } from "next"
import { ThemeProvider } from "next-themes"
import {
  Fira_Code,
  IBM_Plex_Mono,
  JetBrains_Mono,
  Source_Code_Pro,
} from "next/font/google"

import { getSiteUrl, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/lib/seo"
import { APP_THEMES, DEFAULT_THEME } from "@/lib/theme"

import { Navbar } from "./_components/navbar"
import { ClientSideProviders } from "./client-side-providers"

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-jetbrains-mono",
})

const firaCode = Fira_Code({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-fira-code",
})

const ibmPlexMono = IBM_Plex_Mono({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-ibm-plex-mono",
})

const sourceCodePro = Source_Code_Pro({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-source-code-pro",
})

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
      className={`${GeistSans.variable} ${GeistMono.variable} ${jetbrainsMono.variable} ${firaCode.variable} ${ibmPlexMono.variable} ${sourceCodePro.variable}`}
      suppressHydrationWarning
    >
      <head>
        <link
          href="https://api.fontshare.com/v2/css?f[]=clash-display@1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="flex h-screen flex-col bg-background font-geist dark:bg-neutral-900">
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
