// In-memory tracker for consecutive failed active health pings per runner.
// Kept in a dependency-free module so both the watchdog and `runners.heartbeat`
// can update it cleanly without circular imports.

const consecutiveMissedPings = new Map<string, number>()

export function recordRunnerPingSuccess(runnerId: string): void {
  consecutiveMissedPings.delete(runnerId)
}

export function recordRunnerPingFailure(runnerId: string): number {
  const next = (consecutiveMissedPings.get(runnerId) ?? 0) + 1
  consecutiveMissedPings.set(runnerId, next)
  return next
}

export function resetRunnerMissedPings(runnerId: string): void {
  consecutiveMissedPings.delete(runnerId)
}

export function getRunnerMissedPings(runnerId: string): number {
  return consecutiveMissedPings.get(runnerId) ?? 0
}

export function pruneRunnerPingState(
  activeRunnerIds: ReadonlySet<string>,
): void {
  for (const runnerId of consecutiveMissedPings.keys()) {
    if (!activeRunnerIds.has(runnerId)) {
      consecutiveMissedPings.delete(runnerId)
    }
  }
}

export function clearAllRunnerPingState(): void {
  consecutiveMissedPings.clear()
}
