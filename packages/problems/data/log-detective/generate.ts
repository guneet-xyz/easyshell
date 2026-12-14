// Generates the unified testcase 1 fixtures of the Log Detective series
// (problems 51-58) for live_verify grading.
//
// Every problem in the series shares one access log format:
//
//   <ip> - - [<dd>/<Mon>/<yyyy>:<HH>:<MM>:<SS> +0000] "<METHOD> <path> HTTP/1.1" <status> <bytes> <ms>
//
// The output is deterministic: every problem uses its own seeded generator,
// and the gzipped logs have no file name or timestamp in their headers. Each
// fixture combines the edge cases previously split across multiple testcases
// into a single rich container environment.
//
// Usage, from the repository root:
//
//   pnpm --filter @easyshell/problems exec tsx data/log-detective/generate.ts
import { createHash } from "crypto"
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "fs"
import { dirname, join } from "path"
import { fileURLToPath } from "url"
import { gzipSync } from "zlib"

const PROBLEMS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "problems",
)

// ---------------------------------------------------------------- utilities

type Rng = {
  next: () => number
  int: (min: number, max: number) => number
  pick: <T>(items: ReadonlyArray<T>) => T
  chance: (p: number) => boolean
}

/** mulberry32, a small seeded PRNG. */
function seeded(seed: number): Rng {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1))
  return {
    next,
    int,
    pick: (items) => items[int(0, items.length - 1)]!,
    chance: (p) => next() < p,
  }
}

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(`fixture check failed: ${message}`)
}

function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex")
}

function writeSingleTestcase(
  slug: string,
  files: Record<string, string | Buffer>,
) {
  const testcasesDir = join(PROBLEMS_DIR, slug, "testcases")
  mkdirSync(testcasesDir, { recursive: true })
  for (const entry of readdirSync(testcasesDir)) {
    if (entry !== "1") {
      rmSync(join(testcasesDir, entry), { recursive: true, force: true })
    }
  }
  const dir = join(testcasesDir, "1")
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const hashes: Record<string, string> = {}
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content)
    const size = Buffer.byteLength(content)
    check(size < 200_000, `${slug}/1/${name} is ${size} bytes`)
    hashes[name] = sha256(content)
  }
  return hashes
}

function gzip(text: string): Buffer {
  return gzipSync(Buffer.from(text), { level: 9 })
}

/** Seconds since the epoch, in UTC. Months are 1-based. */
function at(day: number, hour: number, minute = 0, second = 0, month = 11) {
  return Date.UTC(2026, month - 1, day, hour, minute, second) / 1000
}

const pad = (n: number) => String(n).padStart(2, "0")

// ---------------------------------------------------------------- access log

type Req = {
  ip: string
  t: number
  method: string
  path: string
  status: number
  bytes: number
  ms: number
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
]

function stamp(t: number) {
  const d = new Date(t * 1000)
  return `${pad(d.getUTCDate())}/${MONTHS[d.getUTCMonth()]}/${d.getUTCFullYear()}:${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000`
}

function accessLog(requests: Array<Req>) {
  return requests
    .toSorted((a, b) => a.t - b.t)
    .map(
      (r) =>
        `${r.ip} - - [${stamp(r.t)}] "${r.method} ${r.path} HTTP/1.1" ${r.status} ${r.bytes} ${r.ms}\n`,
    )
    .join("")
}

/** Grandma, the most loyal user of your Twitter clone. */
const GRANDMA = "198.51.100.42"

const USERS = [
  "melon-usk",
  "the-strokes",
  "grandma",
  "captain-shellbeard",
  "kevin",
  "the-intern",
  "senku",
]

const SEARCHES = [
  "melon+usk",
  "is+this+twitter",
  "grandma+cookie+recipe",
  "how+to+exit+vim",
  "rocket",
  "cats",
  "the+strokes+tickets",
  "pirate+jokes",
]

type Route = (r: Rng) => { method: string; path: string; status: number }

const ROUTES: Array<[number, Route]> = [
  [10, () => ({ method: "GET", path: "/", status: 200 })],
  [
    22,
    (r) => ({
      method: "GET",
      path: r.chance(0.5) ? "/api/feed" : `/api/feed?page=${r.int(2, 9)}`,
      status: 200,
    }),
  ],
  [
    14,
    (r) => ({
      method: "GET",
      path: `/api/posts/${r.int(1, 999)}`,
      status: r.chance(0.08) ? 404 : 200,
    }),
  ],
  [5, () => ({ method: "POST", path: "/api/posts", status: 201 })],
  [
    7,
    (r) => ({
      method: "POST",
      path: `/api/posts/${r.int(1, 999)}/like`,
      status: 204,
    }),
  ],
  [
    6,
    (r) => ({
      method: "GET",
      path: `/api/users/${r.pick(USERS)}`,
      status: 200,
    }),
  ],
  [6, () => ({ method: "GET", path: "/api/trending", status: 200 })],
  [
    4,
    (r) => ({
      method: "GET",
      path: `/api/search?q=${r.pick(SEARCHES)}`,
      status: 200,
    }),
  ],
  [5, () => ({ method: "GET", path: "/api/notifications", status: 200 })],
  [
    6,
    (r) => ({
      method: "GET",
      path: "/static/app.js",
      status: r.chance(0.3) ? 304 : 200,
    }),
  ],
  [
    4,
    (r) => ({
      method: "GET",
      path: "/static/style.css",
      status: r.chance(0.3) ? 304 : 200,
    }),
  ],
  [3, () => ({ method: "GET", path: "/favicon.ico", status: 200 })],
  [
    2,
    (r) => ({
      method: "POST",
      path: "/login",
      status: r.chance(0.2) ? 401 : 200,
    }),
  ],
]
const ROUTE_WEIGHT = ROUTES.reduce((sum, [w]) => sum + w, 0)

type ReqOptions = {
  /** Most bodies are 1-48 KB; with smallBytes, most are 100-999 bytes. */
  smallBytes?: boolean
  minMs?: number
  maxMs?: number
}

function bytesFor(r: Rng, status: number, options: ReqOptions) {
  if (status === 204 || status === 304) return 0
  if (options.smallBytes && r.chance(0.7)) return r.int(100, 999)
  return r.int(1000, 48000)
}

function request(r: Rng, ip: string, t: number, options: ReqOptions = {}): Req {
  let roll = r.next() * ROUTE_WEIGHT
  let route = ROUTES[0]![1]
  for (const [weight, candidate] of ROUTES) {
    roll -= weight
    if (roll < 0) {
      route = candidate
      break
    }
  }
  const { method, path, status } = route(r)
  return {
    ip,
    t,
    method,
    path,
    status,
    bytes: bytesFor(r, status, options),
    ms: r.int(options.minMs ?? 3, options.maxMs ?? 400),
  }
}

/** `count` requests at random times in [start, end) from random clients. */
function traffic(
  r: Rng,
  ips: ReadonlyArray<string>,
  start: number,
  end: number,
  count: number,
  options: ReqOptions = {},
): Array<Req> {
  const requests: Array<Req> = []
  for (let i = 0; i < count; i++)
    requests.push(request(r, r.pick(ips), r.int(start, end - 1), options))
  return requests
}

/** `count` copies of a request at random times in [start, end). */
function burst(
  r: Rng,
  count: number,
  start: number,
  end: number,
  make: (t: number, i: number) => Partial<Req> & { ip?: string },
  ips: ReadonlyArray<string> = [],
): Array<Req> {
  const requests: Array<Req> = []
  for (let i = 0; i < count; i++) {
    const t = r.int(start, end - 1)
    const status = 200
    requests.push({
      ip: ips.length > 0 ? r.pick(ips) : "203.0.113.1",
      t,
      method: "GET",
      path: "/",
      status,
      bytes: bytesFor(r, status, {}),
      ms: r.int(3, 400),
      ...make(t, i),
    })
  }
  return requests
}

const IPV4_PREFIXES = [
  "203.0.113.",
  "198.51.100.",
  "192.0.2.",
  "10.0.0.",
  "172.16.4.",
  "192.168.1.",
]

function ipv4Pool(r: Rng, n: number, exclude: ReadonlyArray<string> = []) {
  const pool = new Set<string>()
  while (pool.size < n) {
    const ip = `${r.pick(IPV4_PREFIXES)}${r.int(1, 254)}`
    if (ip !== GRANDMA && !exclude.includes(ip)) pool.add(ip)
  }
  return [...pool]
}

function ipv6Pool(r: Rng, n: number) {
  const hex = () => r.int(1, 0xffff).toString(16)
  const pool = new Set<string>()
  while (pool.size < n) {
    pool.add(
      r.chance(0.5)
        ? `2001:db8:${hex()}::${hex()}`
        : `2001:db8:${hex()}:${hex()}:${hex()}:${hex()}:${hex()}:${hex()}`,
    )
  }
  return [...pool]
}

/** Every client makes at least one request, the others are random. */
function everyoneKnocks(
  r: Rng,
  ips: ReadonlyArray<string>,
  start: number,
  end: number,
  count: number,
) {
  return [
    ...ips.map((ip) => request(r, ip, r.int(start, end - 1))),
    ...traffic(r, ips, start, end, count - ips.length),
  ]
}

const fields = (line: string) => line.split(" ")
const lines = (log: string) => log.split("\n").filter(Boolean)

// ---------------------------------------------------------------- 51 who-knocked

function whoKnocked() {
  const slug = "who-knocked"
  const r = seeded(51)
  const night = [at(13, 22), at(14, 8)] as const
  const prefixTricky = [
    "10.0.0.1",
    "10.0.0.10",
    "10.0.0.100",
    "10.0.0.11",
    "10.0.0.110",
    "192.168.1.2",
    "192.168.1.20",
    "192.168.1.200",
    "192.168.1.21",
    "203.0.113.5",
    "203.0.113.50",
  ]
  const ips = [
    GRANDMA,
    ...prefixTricky,
    ...ipv4Pool(r, 55, prefixTricky),
    ...ipv6Pool(r, 18),
  ]
  const log = accessLog(everyoneKnocks(r, ips, ...night, 680))
  const column = lines(log).map((l) => fields(l)[0]!)
  const uniqueCount = new Set(column).size
  const runs = column.filter((ip, i) => ip !== column[i - 1]).length
  check(uniqueCount === ips.length, `${slug}: all ${ips.length} clients knock`)
  check(runs !== uniqueCount, `${slug}: uniq without sort fails`)
  check(column.length > uniqueCount * 5, `${slug}: many repeated requests`)
  const hashes = writeSingleTestcase(slug, { "access.log": log })
  console.log(
    `[51 ${slug}] lines=${column.length} unique=${uniqueCount} runs=${runs} sha=${hashes["access.log"]}`,
  )
}

// ---------------------------------------------------------------- 52 status-report

function statusReport() {
  const slug = "status-report"
  const r = seeded(52)
  const ips = ipv4Pool(r, 45)
  const day = [at(14, 9), at(14, 17)] as const
  const errors = (count: number, path: string, status: number) =>
    burst(
      r,
      count,
      ...day,
      () => ({ path, status, bytes: r.int(1000, 1999) }),
      ips,
    )

  const log = accessLog([
    ...traffic(r, ips, ...day, 420),
    ...traffic(r, ips, ...day, 160, { smallBytes: true }),
    ...errors(4, "/api/feed", 500),
    ...errors(3, "/api/notifications", 502),
    ...errors(2, "/api/trending", 503),
    ...errors(5, "/api/posts", 429),
    ...errors(3, "/home", 301),
    // Grandma's smart kettle found the API.
    ...burst(r, 1, ...day, () => ({
      ip: GRANDMA,
      path: "/api/teapot",
      status: 418,
      bytes: 1418,
    })),
    // 3-digit decoys in paths and byte sizes.
    ...burst(
      r,
      4,
      ...day,
      () => ({ path: "/api/posts/200", status: 404, bytes: 200 }),
      ips,
    ),
    ...burst(
      r,
      5,
      ...day,
      () => ({ path: "/api/posts/404", status: 200, bytes: 500 }),
      ips,
    ),
    ...burst(
      r,
      3,
      ...day,
      () => ({ path: "/api/posts/500", status: 200, bytes: 404 }),
      ips,
    ),
    ...burst(
      r,
      2,
      ...day,
      () => ({ path: "/api/feed?page=301", status: 503, bytes: 301 }),
      ips,
    ),
  ])

  const counts = new Map<number, number>()
  for (const l of lines(log)) {
    const st = Number(fields(l)[8])
    counts.set(st, (counts.get(st) ?? 0) + 1)
  }
  check(counts.has(418), `${slug}: includes Grandma's 418`)
  check(counts.size >= 10, `${slug}: at least 10 status codes`)
  const expected = [...counts.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([s, c]) => `${s} ${c}`)
    .join("\n")
  // Verify grep-for-status decoy trap fires on 500
  const grep500 = lines(log).filter((l) => l.includes(" 500 ")).length
  check(grep500 > counts.get(500)!, `${slug}: grep 500 decoy trap`)

  const hashes = writeSingleTestcase(slug, { "access.log": log })
  console.log(
    `[52 ${slug}] lines=${lines(log).length} statuses=${counts.size} src_sha=${hashes["access.log"]} out_sha=${sha256(expected + "\n")}`,
  )
  console.log(expected)
}

// ---------------------------------------------------------------- 53 rush-hour

function hourly(
  r: Rng,
  ips: ReadonlyArray<string>,
  day: number,
  counts: ReadonlyArray<number>,
) {
  return counts.flatMap((count, hour) =>
    traffic(r, ips, at(day, hour), at(day, hour + 1), count),
  )
}

function busiest(log: string) {
  const byHour = new Map<string, number>()
  const bySlot = new Map<string, number>()
  for (const line of lines(log)) {
    const ts = fields(line)[3]!
    const hour = ts.slice(13, 15)
    byHour.set(hour, (byHour.get(hour) ?? 0) + 1)
    bySlot.set(ts.slice(1, 15), (bySlot.get(ts.slice(1, 15)) ?? 0) + 1)
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()].toSorted((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  return { hours: top(byHour), slots: top(bySlot) }
}

function rushHour() {
  const slug = "rush-hour"
  const r = seeded(53)
  // Heavy IPv6 traffic so naive `cut -d: -f2` extracts `db8` instead of the hour.
  const ips = [...ipv6Pool(r, 35), ...ipv4Pool(r, 15)]

  // Three days of traffic:
  // - Single-slot 3 a.m. spike on Nov 14 (74 reqs in one slot -> total 78 for hour 03)
  // - Multi-day tie for busiest hour between 07 (32+34+30 = 96) and 21 (35+31+30 = 96)
  //   Earliest hour wins (07 96), and it has a leading zero!
  const day13 = [
    6, 4, 3, 2, 2, 3, 8, 32, 16, 15, 13, 16, 22, 20, 14, 15, 16, 19, 23, 27, 29,
    35, 25, 14,
  ]
  const day14 = [
    5, 4, 3, 74, 2, 4, 7, 34, 18, 16, 14, 15, 21, 19, 15, 14, 17, 20, 22, 26,
    28, 31, 24, 13,
  ]
  const day15 = [
    5, 3, 2, 2, 1, 3, 7, 30, 15, 14, 13, 15, 20, 18, 13, 14, 15, 18, 21, 25, 27,
    30, 22, 12,
  ]

  const log = accessLog([
    ...hourly(r, ips, 13, day13),
    ...hourly(r, ips, 14, day14),
    ...hourly(r, ips, 15, day15),
  ])

  const { hours, slots } = busiest(log)
  check(
    hours[0]![0] === "07" &&
      hours[1]![0] === "21" &&
      hours[0]![1] === 96 &&
      hours[1]![1] === 96,
    `${slug}: 07 and 21 tie at 96 (got ${JSON.stringify(hours.slice(0, 3))})`,
  )
  check(hours[2]![1] < 96, `${slug}: only two hours tie for top`)
  check(
    slots[0]![0] === "14/Nov/2026:03" && slots[0]![1] === 74,
    `${slug}: single-slot spike at 14/Nov/2026:03`,
  )
  // Verify IPv6 colon trap fires on `cut -d: -f2`
  const colon2 = new Map<string, number>()
  for (const l of lines(log)) {
    const f2 = l.split(":")[1]!
    colon2.set(f2, (colon2.get(f2) ?? 0) + 1)
  }
  const topColon2 = [...colon2.entries()].toSorted((a, b) => b[1] - a[1])[0]!
  check(topColon2[0] === "db8", `${slug}: IPv6 colon trap`)

  const hashes = writeSingleTestcase(slug, { "access.log": log })
  console.log(
    `[53 ${slug}] lines=${lines(log).length} answer="07 96" tie="21 96" slot_trap="03 74" sha=${hashes["access.log"]}`,
  )
}

// ---------------------------------------------------------------- 54 five-hundred-reasons

function fiveHundredReasons() {
  const slug = "five-hundred-reasons"
  const r = seeded(54)
  const ips = ipv4Pool(r, 45)
  const day = [at(14, 10), at(14, 18)] as const
  const errors = (
    count: number,
    path: string | (() => string),
    status: number,
  ) =>
    burst(
      r,
      count,
      ...day,
      () => ({
        path: typeof path === "string" ? path : path(),
        status,
        bytes: r.int(1000, 1999),
        ms: r.int(200, 3000),
      }),
      ips,
    )

  const searchQueries = [
    ...SEARCHES,
    "kevin",
    "why+is+search+broken",
    "dark+mode",
    "alpine+linux",
    "regex+help",
    "grandma+posts",
    "server+on+fire",
    "coffee+near+me",
    "intern+deploy",
    "mercury+retrograde",
  ]
  let qi = 0
  const nextSearch = () => `/api/search?q=${searchQueries[qi++]}`

  const log = accessLog([
    ...traffic(r, ips, ...day, 480),
    // 4xx scanner noise: outnumbers all 5xx errors combined.
    ...errors(60, "/wp-admin", 404),
    ...errors(35, "/wp-login.php", 404),
    ...errors(25, "/api/admin", 403),
    // True #1 5xx endpoint (/api/search = 18 total): every error has a unique
    // query string AND only 4 of them are plain 500s.
    ...errors(4, nextSearch, 500),
    ...errors(6, nextSearch, 502),
    ...errors(5, nextSearch, 503),
    ...errors(3, nextSearch, 504),
    // Query-string trap: /api/upload has 10 5xx with NO query string, so
    // failing to strip `?query` makes /api/upload win.
    ...errors(3, "/api/upload", 500),
    ...errors(4, "/api/upload", 502),
    ...errors(3, "/api/upload", 504),
    // 500-only trap: /api/feed has 9 plain 500s (+ 2x 503 = 11 total), so
    // checking only `$9 == 500` makes /api/feed win.
    ...errors(6, "/api/feed", 500),
    ...errors(3, () => `/api/feed?page=${r.int(2, 5)}`, 500),
    ...errors(2, "/api/feed?page=2", 503),
    // Minor 5xx endpoints.
    ...errors(5, "/api/notifications", 502),
    ...errors(4, "/login", 503),
    // 500-byte 200 OK decoys: win if you grep for ` 5[0-9]{2} ` anywhere.
    ...burst(
      r,
      30,
      ...day,
      () => ({ path: "/api/posts/500", status: 200, bytes: 500 }),
      ips,
    ),
  ])

  const countBy = (
    pred: (line: string, f: Array<string>) => boolean,
    strip: boolean,
  ) => {
    const c = new Map<string, number>()
    for (const l of lines(log)) {
      const f = fields(l)
      if (!pred(l, f)) continue
      const p = strip ? f[6]!.split("?")[0]! : f[6]!
      c.set(p, (c.get(p) ?? 0) + 1)
    }
    return [...c.entries()].toSorted((a, b) => b[1] - a[1])
  }

  const trueTop = countBy((_, f) => f[8]!.startsWith("5"), true)
  const noStripTop = countBy((_, f) => f[8]!.startsWith("5"), false)
  const only500Top = countBy((_, f) => f[8] === "500", true)
  const ge400Top = countBy((_, f) => Number(f[8]) >= 400, true)
  const grepTop = countBy((l) => / 5\d\d /.test(l), true)

  check(
    trueTop[0]![0] === "/api/search" && trueTop[0]![1] === 18,
    `${slug}: /api/search wins with 18 (got ${JSON.stringify(trueTop.slice(0, 3))})`,
  )
  check(noStripTop[0]![0] === "/api/upload", `${slug}: unstripped query trap`)
  check(only500Top[0]![0] === "/api/feed", `${slug}: 500-only trap`)
  check(ge400Top[0]![0] === "/wp-admin", `${slug}: 4xx trap`)
  check(grepTop[0]![0] === "/api/posts/500", `${slug}: 500-byte grep trap`)

  const hashes = writeSingleTestcase(slug, { "access.log": log })
  console.log(
    `[54 ${slug}] lines=${lines(log).length} winner=${trueTop[0]![0]} (${trueTop[0]![1]}) top3=${JSON.stringify(trueTop.slice(0, 3))} sha=${hashes["access.log"]}`,
  )
}

// ---------------------------------------------------------------- 55 snail-mail

function snailMail() {
  const slug = "snail-mail"
  const r = seeded(55)
  const ips = ipv4Pool(r, 40)
  const day = [at(14, 9), at(14, 21)] as const

  /** Slow requests, in this exact chronological order in the log. */
  const slow = (list: Array<[number, string, string]>) =>
    list.map(([ms, method, path], i) => ({
      ...request(r, r.pick(ips), at(14, 11, 0, 0) + i * 1800),
      method,
      path,
      status: 200,
      bytes: r.int(1000, 48000),
      ms,
    }))

  const log = accessLog([
    ...traffic(r, ips, ...day, 400, { minMs: 100, maxMs: 999 }),
    ...slow([
      [4200, "GET", "/api/users/kevin"],
      [10500, "GET", "/api/users/melon-usk/followers"],
      [4200, "GET", "/api/feed?page=3"],
      [9950, "GET", "/api/trending"],
      [12000, "POST", "/api/upload"],
      [4200, "POST", "/api/posts"],
      [4200, "GET", "/api/search?q=how+to+exit+vim"],
    ]),
  ])

  const formatted = lines(log).map((l) => {
    const f = fields(l)
    return { ms: Number(f[10]), text: `${f[10]} ${f[5]!.slice(1)} ${f[6]}` }
  })
  const expected = formatted
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, 5)
    .map((x) => x.text)
    .join("\n")

  // Verify unstable sort (lex asc or lex desc tie-break) differs from stable order.
  const unstableAsc = formatted
    .toSorted((a, b) => b.ms - a.ms || (a.text < b.text ? -1 : 1))
    .slice(0, 5)
    .map((x) => x.text)
    .join("\n")
  const unstableDesc = formatted
    .toSorted((a, b) => b.ms - a.ms || (b.text < a.text ? -1 : 1))
    .slice(0, 5)
    .map((x) => x.text)
    .join("\n")
  check(unstableAsc !== expected, `${slug}: unstable asc tie-break trap`)
  check(unstableDesc !== expected, `${slug}: unstable desc tie-break trap`)

  const hashes = writeSingleTestcase(slug, { "access.log": log })
  console.log(
    `[55 ${slug}] lines=${lines(log).length} src_sha=${hashes["access.log"]} out_sha=${sha256(expected + "\n")}`,
  )
  console.log(expected)
}

// ---------------------------------------------------------------- 56 crime-scene

const APP_LINES: Array<(r: Rng) => string> = [
  (r) => `INFO [feed] served ${r.int(10, 50)} posts in ${r.int(5, 90)}ms`,
  (r) => `INFO [auth] ${r.pick(USERS)} logged in`,
  (r) => `DEBUG [cache] hit ratio ${r.int(60, 99)}%`,
  (r) =>
    `INFO [posts] new post by ${r.pick(USERS)} (${r.int(3, 280)} characters)`,
  (r) => `WARN [db] slow query on posts (${r.int(500, 2000)}ms)`,
  () => `DEBUG [scheduler] tick`,
  (r) => `INFO [likes] ${r.pick(USERS)} liked post ${r.int(1, 999)}`,
  (r) => `WARN [auth] failed login for ${r.pick(USERS)}`,
  (r) =>
    `ERROR [mail] could not send the daily digest to ${r.pick(USERS)}@example.com`,
  (r) =>
    `INFO [search] "${r.pick(SEARCHES).replaceAll("+", " ")}" returned ${r.int(0, 40)} results`,
]

const INCIDENTS: Array<[string, string, string]> = [
  [
    "WARN [db] connection pool at 10/10",
    "ERROR [db] timed out waiting for a free connection",
    "FATAL [db] connection pool exhausted, shutting down",
  ],
  [
    "INFO [feed] rendering Melon Usk's 47-part thread",
    "WARN [feed] heap at 61/64 MiB",
    "FATAL [feed] out of memory",
  ],
  [
    "INFO [deploy] the intern started a deploy (Friday, 16:58)",
    "WARN [deploy] skipping tests to save time",
    "FATAL [api] config.yaml not found",
  ],
  [
    "WARN [disk] /var/log is 99% full",
    "ERROR [logger] could not write to app.log",
    "FATAL [disk] no space left on device",
  ],
  [
    'INFO [auth] password reset requested for "grandma" from 203.0.113.66',
    "WARN [auth] 400 password resets in 1 minute",
    "FATAL [auth] rate limiter crashed: integer overflow",
  ],
  [
    "INFO [cron] Captain Shellbeard's treasure-map backup started",
    "ERROR [cron] backup is 4 TB, expected 4 MB",
    "FATAL [storage] bucket deleted itself out of shame",
  ],
]

function appLog(
  r: Rng,
  length: number,
  fatal: Array<number>,
  extra: Record<number, string> = {},
) {
  const messages = Array.from({ length }, () => r.pick(APP_LINES)(r))
  const offset = r.int(0, INCIDENTS.length - 1)
  for (const [k, n] of fatal.entries()) {
    const [clue1, clue2, crash] = INCIDENTS[(offset + k) % INCIDENTS.length]!
    messages[n - 1] = crash
    if (n >= 2 && !fatal.includes(n - 1)) messages[n - 2] = clue2
    if (n >= 3 && !fatal.includes(n - 2) && !fatal.includes(n - 1))
      messages[n - 3] = clue1
    if (n < length && !fatal.includes(n + 1))
      messages[n] = "INFO [supervisor] restarting the app"
  }
  for (const [n, message] of Object.entries(extra))
    messages[Number(n) - 1] = message
  let t = at(14, 2, 54)
  return messages
    .map((message) => {
      t += r.int(1, 25)
      const d = new Date(t * 1000)
      const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
      const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
      return `${date} ${time} ${message}\n`
    })
    .join("")
}

function fatalWithContext(log: string) {
  const all = lines(log)
  const output: Array<string> = []
  let lastPrinted = -1
  all.forEach((line, i) => {
    if (!line.includes("FATAL")) return
    const start = Math.max(0, i - 2, lastPrinted + 1)
    if (lastPrinted >= 0 && start > lastPrinted + 1) output.push("--")
    output.push(...all.slice(start, i + 1))
    lastPrinted = i
  })
  return output.join("\n")
}

function crimeScene() {
  const slug = "crime-scene"
  const r = seeded(56)
  // Combines: top-of-file match (1) + overlapping (3), standalone (18),
  // substring FATALITY (34), adjacent (49, 50), overlapping 2-apart (62, 64),
  // touching 3-apart (78, 81), and 3 lowercase "fatal" decoys (27, 71, 88).
  const fatalLines = [1, 3, 18, 49, 50, 62, 64, 78, 81]
  const extra: Record<number, string> = {
    27: "WARN [auth] non-fatal: token refresh retried",
    34: "INFO [games] Kevin won a round of Mortal Kombat in the break room: FATALITY",
    71: "ERROR [feed] fatal-looking error, but we caught it",
    88: "INFO [supervisor] app restarted, no fatal errors since",
  }
  const log = appLog(r, 95, fatalLines, extra)
  const matches = lines(log).flatMap((l, i) =>
    l.includes("FATAL") ? [i + 1] : [],
  )
  const expectedMatchLines = [...fatalLines, 34].toSorted((a, b) => a - b)
  check(
    matches.join() === expectedMatchLines.join(),
    `${slug}: FATAL lines ${matches.join()}`,
  )
  const expectedOut = fatalWithContext(log)
  const hashes = writeSingleTestcase(slug, { "app.log": log })
  console.log(
    `[56 ${slug}] lines=${lines(log).length} fatals=${matches.length} out_lines=${lines(expectedOut).length} src_sha=${hashes["app.log"]} out_sha=${sha256(expectedOut + "\n")}`,
  )
}

// ---------------------------------------------------------------- 57 rotated-and-zipped

const SCANS = [
  "/wp-admin",
  "/wp-login.php",
  "/xmlrpc.php",
  "/.env",
  "/phpmyadmin",
]

function rotatedAndZipped() {
  const slug = "rotated-and-zipped"
  const r = seeded(57)
  const ips = ipv4Pool(r, 40)
  const scanners = ipv4Pool(r, 3, ips)

  const decoys = (daysAgo: number) => {
    const start = at(14 - daysAgo, 0)
    const end = at(15 - daysAgo, 0)
    return [
      ...burst(
        r,
        3,
        start,
        end,
        () => ({ path: "/api/posts/404", bytes: r.int(1000, 9999) }),
        ips,
      ),
      ...burst(
        r,
        2,
        start,
        end,
        () => ({ path: "/static/404-cat.png", bytes: 40404 }),
        ips,
      ),
      ...burst(
        r,
        3,
        start,
        end,
        () => ({ path: "/api/feed", bytes: 404 }),
        ips,
      ),
      ...burst(
        r,
        3,
        start,
        end,
        () => ({ path: "/api/trending", ms: 404 }),
        ips,
      ),
    ]
  }

  const day = (daysAgo: number, count: number) => {
    const start = at(14 - daysAgo, 0)
    const end = at(15 - daysAgo, 0)
    const scans = burst(
      r,
      r.int(10, 22),
      start,
      end,
      () => ({
        path: r.pick(SCANS),
        status: 404,
        bytes: r.int(1000, 1999),
      }),
      scanners,
    )
    return accessLog([
      ...traffic(r, ips, start, end, count - scans.length),
      ...scans,
      ...decoys(daysAgo),
    ])
  }

  const rawLogs = [
    day(0, 110),
    day(1, 110),
    day(2, 110),
    day(3, 110),
    day(4, 110),
    day(5, 110),
  ]

  const files: Record<string, string | Buffer> = {
    "access.log": rawLogs[0]!,
    "access.log.1": rawLogs[1]!,
    "access.log.2.gz": gzip(rawLogs[2]!),
    "access.log.3.gz": gzip(rawLogs[3]!),
    "access.log.4.gz": gzip(rawLogs[4]!),
    "access.log.5.gz": gzip(rawLogs[5]!),
  }

  let total404 = 0
  let plain404 = 0
  let grepSpace404 = 0
  rawLogs.forEach((txt, idx) => {
    for (const l of lines(txt)) {
      if (fields(l)[8] === "404") {
        total404++
        if (idx <= 1) plain404++
      }
      if (l.includes(" 404 ")) grepSpace404++
    }
  })
  check(
    plain404 > 0 && total404 > plain404,
    `${slug}: gz files contribute 404s`,
  )
  check(grepSpace404 > total404, `${slug}: grep ' 404 ' decoy trap`)

  const hashes = writeSingleTestcase(slug, files)
  console.log(
    `[57 ${slug}] total404=${total404} plain404=${plain404} grepSpace404=${grepSpace404} hashes=${JSON.stringify(hashes)}`,
  )
}

// ---------------------------------------------------------------- 58 bot-hunter

function botHunter() {
  const slug = "bot-hunter"
  const r = seeded(58)

  const bot = (
    ip: string,
    minute: number,
    count: number,
    first = 0,
    last = 59,
  ) =>
    burst(r, count, minute + first, minute + last + 1, () => ({
      ip,
      path: r.chance(0.7) ? "/api/feed" : `/api/users/${r.pick(USERS)}`,
      ms: r.int(3, 40),
    }))

  const grandma = (start: number, end: number) => {
    const requests: Array<Req> = []
    for (let t = start + r.int(0, 30); t < end; t += r.int(20, 40))
      requests.push({
        ...request(r, GRANDMA, t),
        method: "GET",
        path: "/api/feed",
        status: 200,
      })
    return requests
  }

  const specialIps = [
    "10.0.0.10",
    "10.0.0.9",
    "2001:db8:bad::b07",
    "203.0.113.21",
    "203.0.113.66",
    "192.0.2.10",
    "203.0.113.20",
    "198.51.100.30",
    "192.0.2.77",
  ]
  const humanPool = ipv4Pool(r, 55, specialIps)

  const log = accessLog([
    ...[13, 14, 15].flatMap((d) => [
      ...traffic(r, humanPool, at(d, 3), at(d, 4, 30), 220),
      ...grandma(at(d, 3), at(d, 4, 30)),
      // Same clock minute (03:17) across 3 different nights: 12/min, 36 combined.
      ...bot("192.0.2.77", at(d, 3, 17), 12),
    ]),
    // True bots (5 total, including IPv6 + byte-order pair 10.0.0.10 / 10.0.0.9
    // + multi-minute repeat bot 203.0.113.66 + exact 21/min boundary 203.0.113.21).
    ...bot("10.0.0.10", at(14, 3, 30), 60),
    ...bot("10.0.0.9", at(14, 3, 45), 25),
    ...bot("2001:db8:bad::b07", at(14, 4, 10), 25),
    ...bot("203.0.113.21", at(14, 3, 21), 21),
    ...bot("203.0.113.66", at(13, 3, 5), 35),
    ...bot("203.0.113.66", at(15, 3, 41), 28),
    // Human decoys:
    // 1. Busy human: 10 req/min for 6 minutes = 60 total.
    ...[0, 1, 2, 3, 4, 5].flatMap((m) =>
      bot("192.0.2.10", at(14, 3, 20 + m), 10),
    ),
    // 2. Exact boundary human: 20 req in one minute (NOT > 20).
    ...bot("203.0.113.20", at(14, 3, 20), 20),
    // 3. Cross-minute burst: 15 req at 03:59 + 15 req at 04:00 (30 in 35s).
    ...bot("198.51.100.30", at(14, 3, 59), 15, 40, 59),
    ...bot("198.51.100.30", at(14, 4, 0), 15, 0, 15),
  ])

  const expected = [
    "10.0.0.10",
    "10.0.0.9",
    "2001:db8:bad::b07",
    "203.0.113.21",
    "203.0.113.66",
  ]

  const perMin = new Map<string, number>()
  const perHhmm = new Map<string, number>()
  for (const l of lines(log)) {
    const f = fields(l)
    const ip = f[0]!
    const kMin = `${ip} ${f[3]!.slice(1, 18)}`
    const kHhmm = `${ip} ${f[3]!.slice(13, 18)}`
    perMin.set(kMin, (perMin.get(kMin) ?? 0) + 1)
    perHhmm.set(kHhmm, (perHhmm.get(kHhmm) ?? 0) + 1)
  }

  const found = [
    ...new Set(
      [...perMin].filter(([, n]) => n > 20).map(([k]) => k.split(" ")[0]!),
    ),
  ].toSorted()
  check(
    found.join("\n") === expected.join("\n"),
    `${slug}: expected ${expected.join()}, got ${found.join()}`,
  )
  check(
    perMin.get("203.0.113.20 14/Nov/2026:03:20") === 20,
    `${slug}: exact 20 boundary decoy`,
  )
  check(
    (perHhmm.get("192.0.2.77 03:17") ?? 0) === 36,
    `${slug}: same HH:MM across days decoy`,
  )
  const repeatBuckets = [...perMin].filter(
    ([k, n]) => k.startsWith("203.0.113.66 ") && n > 20,
  ).length
  check(repeatBuckets === 2, `${slug}: multi-minute bot needs sort -u`)

  const hashes = writeSingleTestcase(slug, { "access.log": log })
  console.log(
    `[58 ${slug}] lines=${lines(log).length} bots=${JSON.stringify(found)} src_sha=${hashes["access.log"]} out_sha=${sha256(expected.join("\n") + "\n")}`,
  )
}

whoKnocked()
statusReport()
rushHour()
fiveHundredReasons()
snailMail()
crimeScene()
rotatedAndZipped()
botHunter()
console.log("Log Detective unified live_verify fixtures written.")
