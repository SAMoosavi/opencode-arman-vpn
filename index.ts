import { Plugin } from "@opencode/plugin"
import { setTimeout as delay } from "node:timers/promises"

const id = "auto-resume"
const BASE_DELAY = 60_000
const MAX_DELAY = 900_000

type Failure = {
  type: string
  message: string
  status?: number
}

function isRetryable(error: Failure) {
  return (
    error.status === 429 ||
    (
      error.type.startsWith("provider.") &&
      error.type.endsWith("-limit")
    ) ||
    /ECONNRESET|ETIMEDOUT|socket hang up/i.test(
      error.message
    )
  )
}

export default Plugin.define({
  id,

  async setup(ctx) {
    const lifetime = new AbortController()
    const pending = new Set<string>()

    const attempts = new Map<
      string,
      { count: number; time: number }
    >()

    console.log(`[${id}] Automatic recovery enabled`)

    const resume = async (sessionID: string) => {
      if (pending.has(sessionID)) return

      pending.add(sessionID)

      const previous = attempts.get(sessionID)

      const count =
        previous && Date.now() - previous.time < 3600000
          ? previous.count + 1
          : 1

      attempts.set(sessionID, {
        count,
        time: Date.now(),
      })

      const wait = Math.min(
        BASE_DELAY * 2 ** Math.min(count - 1, 10),
        MAX_DELAY
      )

      try {
        console.log(
          `[${id}] Retry ${count} in ${wait / 1000}s`
        )

        await delay(wait, undefined, {
          signal: lifetime.signal,
        })

        pending.delete(sessionID)

        await ctx.session.prompt({
          sessionID,
          text: "continue",
        })

        console.log(`[${id}] Continue submitted`)
      } catch (error) {
        pending.delete(sessionID)

        if (!lifetime.signal.aborted) {
          console.warn(`[${id}]`, error)
        }
      }
    }

    const watch = async () => {
      while (!lifetime.signal.aborted) {
        try {
          for await (const event of ctx.event.subscribe({
            signal: lifetime.signal,
            types: ["session.execution.failed"],
          })) {
            const { sessionID, error } = event.data

            if (!isRetryable(error)) continue

            console.log(
              `[${id}] Failure detected:`,
              error.message
            )

            void resume(sessionID)
          }
        } catch (error) {
          if (lifetime.signal.aborted) break

          console.warn(`[${id}] Reconnecting watcher`)
        }

        await delay(5000, undefined, {
          signal: lifetime.signal,
        })
      }
    }

    void watch().catch((error) => {
      if (!lifetime.signal.aborted) {
        console.warn(`[${id}]`, error)
      }
    })

    return () => lifetime.abort()
  },
})
