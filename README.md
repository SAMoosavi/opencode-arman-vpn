# Arman VPN for OpenCode

Add a `/vpn` command to OpenCode that switches the Arman VPN location through the running Arman VPN app's local dashboard API, and log the Arman VPN location list when a free-model/provider limit failure happens. Switching stays manual: the plugin only logs, it does not change the VPN automatically.

## Install

Requires **OpenCode V2** and a running **Arman VPN** app with its dashboard enabled on `127.0.0.1:10820` (the default).

```sh
opencode plugin add github:SAMoosavi/opencode-arman-vpn
opencode plugin list
```

## Usage

In any OpenCode session:

```text
/vpn germany       switch by country name or code (also /vpn de)
/vpn auto          let Arman VPN pick the recommended location
/vpn fastest       let Arman VPN pick the fastest location
/vpn list          show available locations and the current one
/vpn cycle         test every location (set each, wait 100 ms), then restore the current one
```

There is also a `/resume` command that sends `continue` (or `/resume <text>`) as a normal prompt to the current session.

The result appears in the transcript. Switching restarts the Arman proxy, as it does from the dashboard. The plugin reads the local API token from `~/.local/share/arman-vpn/local-api.token` (or `$XDG_DATA_HOME/arman-vpn/local-api.token`) when present.

If Arman VPN listens somewhere else, set the `url` option in your `opencode.jsonc`:

```jsonc
{
  "plugins": [
    {
      "package": "github:SAMoosavi/opencode-arman-vpn",
      "options": { "url": "http://127.0.0.1:10820" }
    }
  ]
}
```

## Limit logging

The plugin subscribes to `session.execution.failed`. On a provider limit failure (`provider.*-limit`, such as `provider.free-limit`, or HTTP `429`) it fetches the current Arman VPN locations and writes them to:

```text
${XDG_STATE_HOME:-~/.local/state}/opencode/limit-events.jsonl
```

One JSON object per line:

```json
{"time":"2026-12-22T06:43:40.737Z","sessionID":"ses_...","current":"DE","locations":[{"code":"DE","name":"Germany","city":"Germany"}]}
```

The `isLimitError(error)` helper in `index.ts` does the matching.

## Uninstall

```sh
opencode plugin remove github:SAMoosavi/opencode-arman-vpn
```
