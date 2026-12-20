export interface LegacyRedirect {
  source: string
  destination: string
  permanent: true
}

/**
 * Permanent (HTTP 308) redirects for legacy Series URLs retired or renamed when
 * reorganizing the catalog into topic-only Series composed into Tracks.
 */
export const LEGACY_SERIES_REDIRECTS: ReadonlyArray<LegacyRedirect> = [
  {
    source: "/series/lfcs-labs",
    destination: "/tracks/lfcs",
    permanent: true,
  },
  {
    source: "/series/ckad-labs",
    destination: "/tracks/ckad",
    permanent: true,
  },
  {
    source: "/series/systemd-operations",
    destination: "/series/linux-systemd-and-operations",
    permanent: true,
  },
  {
    source: "/series/parsing",
    destination: "/series/data-wrangling",
    permanent: true,
  },
  {
    source: "/series/secrets-and-ciphers",
    destination: "/series/secrets-and-integrity",
    permanent: true,
  },
]
