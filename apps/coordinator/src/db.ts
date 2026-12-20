import { createDb } from "@easyshell/db"

import { env } from "./env"

export const db = createDb(env.DATABASE_URL)

export async function closeDb(timeoutSeconds = 5): Promise<void> {
  await db.$client.end({ timeout: timeoutSeconds })
}
