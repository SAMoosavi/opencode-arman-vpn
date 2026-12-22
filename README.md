# Arman VPN for OpenCode

Add a `/vpn` command to OpenCode that switches the Arman VPN location through the running Arman VPN app's local dashboard API. Manual only: it does not react to model errors or usage limits.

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
```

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

## Uninstall

```sh
opencode plugin remove github:SAMoosavi/opencode-arman-vpn
```
