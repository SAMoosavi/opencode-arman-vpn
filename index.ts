import { Plugin } from "@opencode/plugin"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"

const id = "auto-resume"
const BASE_DELAY = 60_000
const MAX_DELAY = 900_000
const defaultURL = "http://127.0.0.1:10820"
const dataDir = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "arman-vpn")

type Failure = {
  type: string
  message: string
  status?: number
}

type Location = {
  code: string
  name: string
  ping_ms?: number
}

function createApi(base: string) {
  return async (path: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    try {
      const token = (await readFile(join(dataDir, "local-api.token"), "utf8")).trim()
      if (token) headers.set("X-Local-Token", token)
    } catch {
      // The token is optional when the dashboard does not require a login.
    }
    const response = await fetch(`${base}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(5_000),
    })
    const data = await response.json().catch(() => undefined)
    if (!response.ok) throw new Error(data?.error ?? `Arman VPN answered HTTP ${response.status}`)
    return data
  }
}

// Pick the lowest-ping location other than the current one, so the retry gets a new exit IP.
export function pickLocation(locations: Location[], current: string) {
  return [...locations]
    .filter((loc) => loc.code !== "REC" && loc.code !== current)
    .sort((a, b) => (a.ping_ms ?? Infinity) - (b.ping_ms ?? Infinity))[0]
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
    const base = typeof ctx.options.url === "string" && ctx.options.url ? ctx.options.url.replace(/\/+$/, "") : defaultURL
    const api = createApi(base)
    const lifetime = new AbortController()
    const pending = new Set<string>()

    const switchLocation = async () => {
      const [locationsData, settingsData] = await Promise.all([
        api("/api/locations"),
        api("/api/settings"),
      ])
      const locations = (locationsData.locations ?? []) as Location[]
      const current: string = settingsData.config?.proxy?.country ?? ""
      const target = pickLocation(locations, current)
      if (!target) return

      await api("/api/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ country: target.code }),
      })
      // shortcut: fixed wait for the Arman proxy restart; poll a readiness endpoint when one is known.
      await delay(1500, undefined, { signal: lifetime.signal })
      console.log(`[${id}] VPN location ${current || "auto"} -> ${target.code} (${target.name})`)
    }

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

        try {
          await switchLocation()
        } catch (error) {
          console.warn(`[${id}] VPN location switch failed:`, error)
        }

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
