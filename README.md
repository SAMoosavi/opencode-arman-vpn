# OpenCode Auto Resume

OpenCode plugin (`auto-resume`) that watches for retryable session failures and sends `continue` to the same session after an exponential backoff.

Retryable failures:

- HTTP `429`
- `provider.*-limit` errors (for example `provider.free-limit`)
- Network errors matching `ECONNRESET`, `ETIMEDOUT`, or `socket hang up`

Backoff starts at 60 seconds, doubles each attempt, and caps at 15 minutes. The plugin reconnects its event watcher after 5 seconds if the subscription drops.

Before sending `continue`, the plugin switches Arman VPN to a different location (lowest ping that is not the current one) through the Arman VPN app's local dashboard API, so the retry gets a new exit IP. Requires Arman VPN running with its dashboard on `127.0.0.1:10820` (the default). If it listens elsewhere, set the `url` option:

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

The plugin reads the local API token from `~/.local/share/arman-vpn/local-api.token` (or `$XDG_DATA_HOME/arman-vpn/local-api.token`) when present. If Arman VPN is unreachable, the switch is logged and `continue` is still sent.

## Install

Requires **OpenCode V2**.

From GitHub:

```sh
opencode plugin add github:SAMoosavi/opencode-arman-vpn
opencode plugin list
```

From a local clone:

```sh
git clone git@github.com:SAMoosavi/opencode-arman-vpn.git
opencode plugin add /path/to/opencode-arman-vpn
```

Or add it manually in `~/.config/opencode/opencode.json`:

```jsonc
{
  "plugins": [
    "/path/to/opencode-arman-vpn"
  ]
}
```

Reload OpenCode after installing:

```sh
opencode reload
# or
opencode service restart
```

Check that the plugin loaded:

```sh
opencode serve --hostname 127.0.0.1 --port 4096
# GET http://127.0.0.1:4096/api/plugin should include id "auto-resume"
```

## Logs

The plugin writes to the OpenCode server log:

```text
[auto-resume] Automatic recovery enabled
[auto-resume] Failure detected: ...
[auto-resume] Retry 1 in 60s
[auto-resume] VPN location BE -> BG (Bulgaria)
[auto-resume] Continue submitted
```

## Uninstall

```sh
opencode plugin remove github:SAMoosavi/opencode-arman-vpn
```

Or remove its entry from `plugins` in `~/.config/opencode/opencode.json` and restart OpenCode.
