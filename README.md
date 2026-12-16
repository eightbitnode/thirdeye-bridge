# thirdeye-bridge

Static host for the Third Eye settings-storage bridge. One file does the work.

**The published URL is permanent. Changing it destroys every user's saved settings.**

---

## What this is

Third Eye (a Deadlock HUD mod) needs somewhere durable to keep player settings.
Panorama exposes no persistent local storage, so the mod embeds a hidden
`CitadelHTMLPanel` — a real Chromium view — and talks to a page loaded in it.

Panorama can push a URL at that page and subscribe to its title. It cannot call
into it. So the protocol is:

| Direction | Channel | Shape |
| --- | --- | --- |
| mod → page | URL fragment | `<url>#<encodeURIComponent(JSON.stringify({q, f, a}))>` |
| page → mod | `document.title` | `TE_RES:` + JSON |

The fragment is **never sent to the server**, and changing only a fragment is a
same-document navigation, so the page loads once and then answers `hashchange`
events without reloading. The config lives in this origin's `localStorage`, which
is why the origin must never change.

There is no backend. GitHub serves a static file and never learns anything.

## Files

| File | Purpose |
| --- | --- |
| `bridge-v1.html` | The whole bridge. One inline script. |
| `sw.js` | Optional offline shell cache. Scope is this directory. |
| `.nojekyll` | Serve files as-is; skip Jekyll processing. |

## Deploying

**Status: deployed.** Live at
`https://eightbitnode.github.io/thirdeye-bridge/bridge-v1.html`, which is the URL
`core/storage_bridge.js` in the Third Eye repo pins as `BRIDGE_URL`.

1. Commit every file in this directory to the default branch, at the repository root.
2. Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. The bridge is live at
   `https://eightbitnode.github.io/thirdeye-bridge/bridge-v1.html`.

**The username is part of the origin.** The account was renamed from `bzihnali` to
`eightbitnode` before any player had stored a config, so the old origin
(`bzihnali.github.io`) was abandoned at zero cost. It will not be free again: once a
player's settings live under an origin, renaming the account silently strands them,
because `localStorage` is scoped to the host. GitHub's repository redirects do not
cover Pages hostnames, so the old URL simply stops resolving.

A private repository is fine here — GitHub Pages serves from private repos on paid
plans, and that is how this one is configured. On a free account the repo would
have to be public instead; either way the served URL is identical, so the choice
does not affect the contract below.

Verify by opening that URL directly. The page should be blank and its tab title
should read `TE_BRIDGE_READY:v1`. The browser console should show no CSP errors.

`tests/test_storage_bridge.js` in the mod repo pins the deployed origin, so a
change to `BRIDGE_URL` fails the suite instead of silently orphaning every
player's config.

## The one rule

**Never change the URL.** Not the repository name, not the path, not to a custom
domain.

`localStorage` is scoped to an origin — scheme + host + port. A different URL is a
different, empty bucket. Every player's saved configuration would still exist on
disk and be permanently unreachable, and they would silently boot on defaults.
There is no redirect that survives this, because the scope is the origin itself.

## Rolling a v2

The version is in the filename on purpose. If the protocol ever has to change,
publish `bridge-v2.html` **alongside** v1 rather than editing v1 in place:

- An edited v1 is invisible until a player's browser refreshes its cache, and a
  stale cached v1 would answer with the old protocol while the mod expects the new
  one. A new filename makes a stale cache a 404 — the mod never sees a ready
  marker and boots on defaults instead of misbehaving.
- Both versions can then be served at once, so old clients keep working.

The storage key `te_config` is deliberately **not** versioned. Keep it stable
across versions so a v2 deploy does not orphan existing data.

`sw.js` cache names must be bumped in step; `activate` deletes caches that are not
the current name.

## Protocol v1 reference

Request `f` values and their `a` argument arrays. **The request id is always the
first argument**, which is also the order each handler is written in:

| `f` | `a` |
| --- | --- |
| `save` | `[id, key, value]` |
| `saveChunk` | `[id, key, part, total, chunk]` |
| `load` | `[id, key]` |
| `next` | `[id, part]` — `id` is the id of the `load` being continued |
| `remove` | `[id, key]` |

Keys and values are standard base64 of UTF-8 bytes (`btoa`/`atob` paired with
`unescape(encodeURIComponent(…))` and `decodeURIComponent(escape(…))`). An id must
match `^te_\d+_\d+$`; anything else is dropped **with no reply**, which the mod can
only observe as a timeout.

For a chunked **save**, every `saveChunk` carries its own request id but the
**same `key`** — the buffer is keyed by the id, so the ids in `q` must differ per
request (a repeat is ignored as a replay) while the key stays fixed. For a chunked
**read**, every `next` must reuse the id of the `load` that opened it, because
that is the buffer key.

Responses are `{ id, ok, _seq, data?, error?, chunked?, part?, total?, savePartAck? }`.
Every `saveChunk` ack — the final one included — carries `savePartAck` with the
part it stored, so the caller can tell it from a redelivered ack of an earlier
chunk; all chunks of one save share the same buffer id.

Three invariants, each of which fails silently if broken:

- **`_seq` must increment on every response.** Assigning `document.title` a string
  it already holds fires no `HTMLTitle` event, so a response identical to the
  previous one would vanish.
- **Chunk commit happens only on the final part, and only when every part is
  present.** `new Array(total)` is sparse and `join('')` skips holes, so a save
  whose final part arrives with an earlier part missing is refused with
  `Missing save chunk <n>` and commits nothing. A truncated config must never be
  reported as saved.
- **Chunks are 1500 characters in both directions.** The title channel truncates
  silently around 4096.

## Security notes

- The page makes **no network requests of any kind**. No `fetch`, no XHR, no
  subresources. It reads and writes its own origin's `localStorage` and sets its
  own title. That is its entire capability.
- The CSP blocks subresource loads, connections and form submissions. It is served
  from this same repository, so it defends against a modified *script*, not against
  a modified *file*. **Whoever can push to this repository controls every user's
  stored settings.** Keep the account secured.
- `github.io` is on the Public Suffix List, so this origin is isolated from every
  other GitHub Pages site. No other project can read this storage.
- Data stored here is a base64 config token, nothing more. No credentials, no
  identifiers, no telemetry.
