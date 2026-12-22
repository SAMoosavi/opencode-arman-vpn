import { Plugin } from "@opencode/plugin"
import { appendFile, mkdir, readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"

const id = "arman-vpn"
const command = "vpn"
const defaultURL = "http://127.0.0.1:10820"
const dataDir = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "arman-vpn")
const logFile = join(
  process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"),
  "opencode",
  "limit-events.jsonl",
)

type Location = { code: string; name: string; city: string }
type Failure = { type: string; message: string; status?: number }

export function isLimitError(error: Failure) {
  return (
    (error.type.startsWith("provider.") && error.type.endsWith("-limit")) ||
    error.status === 429
  )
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

function findLocation(locations: Location[], query: string) {
  const q = query.toLowerCase()
  const exact = locations.find((loc) => loc.code.toLowerCase() === q || loc.name.toLowerCase() === q)
  if (exact) return [exact]
  return locations.filter((loc) => loc.name.toLowerCase().includes(q) || loc.city.toLowerCase().includes(q))
}

function locationList(locations: Location[], current: string) {
  const lines = locations.map((loc) => `${loc.code}  ${loc.name}${current && loc.code === current ? " *" : ""}`)
  return `Available locations (* = current):\n${lines.join("\n")}`
}

export default Plugin.define({
  id,
  async setup(ctx) {
    const base = typeof ctx.options.url === "string" && ctx.options.url ? ctx.options.url.replace(/\/+$/, "") : defaultURL
    const api = createApi(base)
    const lifetime = new AbortController()

    const watch = async () => {
      for await (const event of ctx.event.subscribe({
        signal: lifetime.signal,
        types: ["session.execution.failed"],
      })) {
        const { sessionID } = event.data
        if (!isLimitError(event.data.error)) continue

        let entry
        try {
          const [locationsData, settingsData] = await Promise.all([
            api("/api/locations"),
            api("/api/settings"),
          ])
          entry = {
            time: new Date(event.created).toISOString(),
            sessionID,
            current: settingsData.config?.proxy?.country ?? "",
            locations: ((locationsData.locations ?? []) as Location[]).map(({ code, name, city }) => ({
              code,
              name,
              city,
            })),
          }
        } catch (error) {
          entry = {
            time: new Date(event.created).toISOString(),
            sessionID,
            error: error instanceof Error ? error.message : String(error),
          }
        }
        console.log(`[${id}]`, JSON.stringify(entry))
        await mkdir(dirname(logFile), { recursive: true })
        await appendFile(logFile, `${JSON.stringify(entry)}\n`)
      }
    }

    void watch().catch((error) => {
      if (!lifetime.signal.aborted) console.warn(`[${id}] Event subscription ended:`, error)
    })

    await ctx.command.transform((editor) => {
      editor.add({
        name: "resume",
        description: "Send continue to the current session",
        execute: async ({ sessionID, prompt }) => {
          await ctx.session.prompt({ sessionID, text: prompt.text.trim() || "continue" })
        },
      })
      editor.add({
        name: command,
        description: "Switch Arman VPN location: /vpn <country>, /vpn auto, /vpn fastest, /vpn list, or /vpn cycle",
        execute: async ({ sessionID, prompt }) => {
          const setLocation = (country: string) =>
            api("/api/location", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ country }),
            })

          let text: string
          try {
            const arg = prompt.text.trim().replace(new RegExp(`^/${command}\\b`, "i"), "").trim()
            const [locationsData, settingsData] = await Promise.all([
              api("/api/locations"),
              api("/api/settings"),
            ])
            const locations = (locationsData.locations ?? []) as Location[]
            const current: string = settingsData.config?.proxy?.country ?? ""

            if (!arg || arg.toLowerCase() === "list") {
              text = locationList(locations, current)
            } else if (arg.toLowerCase() === "cycle") {
              const targets = locations.filter((loc) => loc.code !== "REC")
              const results: string[] = []
              for (const loc of targets) {
                try {
                  await setLocation(loc.code)
                  results.push(`${loc.code}  ${loc.name}  ok`)
                } catch (error) {
                  const message = error instanceof Error ? error.message : String(error)
                  results.push(`${loc.code}  ${loc.name}  failed: ${message}`)
                }
                await delay(100)
              }
              if (current) await setLocation(current).catch(() => {})
              const restored = current ? ` Restored ${current}.` : ""
              text = `Cycled ${targets.length} locations (100 ms each):\n${results.join("\n")}\n${restored}`.trimEnd()
            } else if (arg.toLowerCase() === "auto" || arg.toLowerCase() === "recommended") {
              await setLocation("")
              text = "Arman VPN location set to Auto (recommended). The proxy restarts."
            } else if (arg.toLowerCase() === "fastest") {
              await setLocation("fastest")
              text = "Arman VPN location set to Auto (fastest). The proxy restarts."
            } else {
              const matches = findLocation(locations, arg)
              if (matches.length === 0) {
                text = `No location matches "${arg}".\n\n${locationList(locations, current)}`
              } else if (matches.length > 1) {
                text = `"${arg}" matches several locations:\n${locationList(matches, current)}`
              } else {
                const target = matches[0]
                await setLocation(target.code)
                text = `Arman VPN location set to ${target.name} (${target.code}). The proxy restarts.`
              }
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            const hint = error instanceof TypeError ? ` Is Arman VPN running at ${base}?` : ""
            text = `Could not switch Arman VPN location: ${message}.${hint}`
          }

          // resume: false shows the notice in the transcript without starting the agent.
          await ctx.session.synthetic({ sessionID, text, description: text, resume: false })
        },
      })
    })

    return () => lifetime.abort()
  },
})
