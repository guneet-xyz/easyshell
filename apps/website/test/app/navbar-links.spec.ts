import { describe, expect, it } from "vitest"

import { isNavLinkActive, NAV_LINKS } from "@/app/_components/navbar-links"

describe("NavbarLinks active route matching", () => {
  it("exposes the four primary navigation destinations", () => {
    expect(NAV_LINKS).toEqual([
      { name: "Browse", href: "/browse" },
      { name: "Tracks", href: "/tracks" },
      { name: "Exams", href: "/exams" },
      { name: "Wiki", href: "/wiki" },
    ])
  })

  it("matches exact routes and nested subpaths", () => {
    expect(isNavLinkActive("/browse", "/browse")).toBe(true)
    expect(isNavLinkActive("/browse/", "/browse")).toBe(true)
    expect(isNavLinkActive("/tracks/lfcs", "/tracks")).toBe(true)
    expect(isNavLinkActive("/exams/attempts/42", "/exams")).toBe(true)
    expect(isNavLinkActive("/wiki/grep", "/wiki")).toBe(true)
  })

  it("does not match unrelated routes or shared prefix segments", () => {
    expect(isNavLinkActive("/", "/browse")).toBe(false)
    expect(isNavLinkActive("/problems/foo", "/browse")).toBe(false)
    expect(isNavLinkActive("/wiki-guide", "/wiki")).toBe(false)
    expect(isNavLinkActive("/tracks2", "/tracks")).toBe(false)
    expect(isNavLinkActive(null, "/browse")).toBe(false)
    expect(isNavLinkActive(undefined, "/browse")).toBe(false)
  })
})
