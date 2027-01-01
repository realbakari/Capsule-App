# The relay

How a paired phone reaches its computer from another network. Capsule runs no relay
yet, so nothing offers one: **Reach it from anywhere** shows in Settings only while
`remoteRelay` in the settings file names a relay, and then turns it off.

```
phone ── TLS to the relay ── CONNECT <label>.relay.cpcl.dev ──┐
                                                          relay (joins the two)
computer ── TLS to the relay ── one connection, kept open ────┘
phone ═════════ pinned TLS, end to end, as at home ═════════ computer
```

- **Nothing to open at home.** The computer calls out (`uplink.ts`). The relay never
  opens a connection of its own, so it cannot be used to reach anything else.
- **It cannot read what passes.** Inside the tunnel the phone makes the same pinned
  TLS connection as on the local network. The relay sees addresses, times and sizes.
- **No accounts and nothing stored.** A computer's label is the first 40 hex characters
  of the SHA-256 of a secret kept in `remote/remote-relay-secret` (`0600`). Showing
  the secret proves the label. A phone knows only the label, so it cannot stand in
  for the computer. Turning remote access off deletes the secret, so the old label
  leads nowhere.
- **A label is not a key.** Anyone who learns it reaches a TLS listener that still
  asks for a pairing. It is in the pairing code and nowhere public.
- **One TCP connection per phone connection**, so a slow picture cannot hold up an
  approval, and TCP itself slows a fast sender.
- **The newest connection wins**, because after a change of network the old one can
  look alive for a minute. A computer told `replaced` stays away until it is turned
  on again or wakes: two copies of one profile would otherwise take turns.

Why not a tunnel service: its TLS ends at that service, which could then read
every conversation. Why not the website's host: it passes no raw TCP.

## What the phone does

`PairedHost.relay` comes from `ready`, from a `relay` frame when it changes, and from
`relay=` in the pairing code. It is never saved as the computer's own address.
At home the computer's addresses come first and the relay last. On mobile data the
relay comes first, because no home address can answer there. `Connection` starts
over with the home addresses when the network changes.

Inside the tunnel the phone asks for `<label>.local`, not the relay's public name.
iOS checks a public name against the public certificate authorities before the app's
own pin is asked, and refuses the computer's self-signed certificate (`-9802`). A
`.local` name is allowed local networking, so the pin in `PinnedTrust` decides. The
relay accepts both names, and neither is looked up.

## Run one

`packages/remote/relay/` holds the start script, a `Dockerfile` and a `fly.toml`. It
needs one machine with raw TCP on port 443, about 256 MB of memory, and **never two**:
both sides have to meet in the same process.

On Fly.io, from `packages/remote`:

1. `fly apps create capsule-relay`
2. `fly deploy --config relay/fly.toml --ha=false`, which starts one machine rather than two
3. `fly ips list` shows its addresses. Point `relay.cpcl.dev` at them (A and AAAA).
4. `fly certs add relay.cpcl.dev`. Only the relay's own name needs a certificate, since
   labels are never looked up in DNS.
5. `curl https://relay.cpcl.dev/health` answers `ok`

On a server of your own, run `node relay/serve.mjs` with `PORT=443`, and `RELAY_KEY` and
`RELAY_CERT` naming the files of a public certificate. Restart it when they renew.

To use another relay, set `"remoteRelay": "https://relay.example.com"` in the settings
file. A restart of the relay drops its connections; computers and phones come back by
themselves within a minute.

## Before the switch is offered

- The relay answers at its address, and a phone on mobile data has used it.
- `httpsAddress` accepts that address. It refuses every name under `cpcl.dev`, so a
  saved `relay.cpcl.dev` is dropped without a word.
- The switch, its search entry and the phone's hint are back, and `PRIVACY.md`,
  `SECURITY.md` and the phone guide say what the relay sees. Commit `7726a60b` has all
  but the guide.

Tests: `packages/remote/src/relay.test.ts` pairs and talks through a real relay, and
checks that what passes holds no plain text.
