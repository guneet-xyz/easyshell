import createMDX from "@next/mdx"
import type { NextConfig } from "next"

import { env } from "@/env"
import { LEGACY_SERIES_REDIRECTS } from "@/lib/legacy-redirects"

const config: NextConfig = {
  pageExtensions: ["js", "jsx", "md", "mdx", "ts", "tsx"],
  reactStrictMode: false,
  experimental: {
    mdxRs: true,
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
  output: "standalone",
  serverExternalPackages: ["pino", "pino-pretty"],
  async redirects() {
    return [...LEGACY_SERIES_REDIRECTS]
  },
  async rewrites() {
    if (!env.POSTHOG_HOST) return []
    return [
      {
        source: "/ph/static/:path*",
        destination: `https://${env.POSTHOG_HOST}/static/:path*`,
      },
      {
        source: "/ph/:path*",
        destination: `https://${env.POSTHOG_HOST}/:path*`,
      },
    ]
  },
  skipTrailingSlashRedirect: true,
}

const withMDX = createMDX({})

export default withMDX(config)
