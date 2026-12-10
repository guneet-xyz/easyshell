import { auth, getLoginMethods } from "@/lib/server/auth"

import { Client } from "./client"

export default async function Page() {
  const user = (await auth())?.user
  const loggedIn = user !== undefined && !user.isAnonymous

  return (
    <div className="flex h-full w-full items-center justify-center">
      <Client loggedIn={loggedIn} methods={getLoginMethods()} />
    </div>
  )
}
