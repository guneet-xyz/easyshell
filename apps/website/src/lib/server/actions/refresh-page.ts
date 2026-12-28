"use server"

import { refresh } from "next/cache"

/** Sends the current page's data again. Pages call `refreshPage` instead. */
export async function refreshPageData() {
  refresh()
}
