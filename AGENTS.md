<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## MinePanel architecture

- The web UI (root, `src/`) only calls `/api/v1` through `src/lib/api/client.ts`; never use server functions or Lovable Cloud for panel data. Why: the product is self-hosted and its backend is the Go service in `backend/`.
- `VITE_MINEPANEL_LIVE=1` means a real panel; otherwise `src/lib/api/demo.ts` serves labelled sample data. Every new API route needs a demo answer and a type in `src/lib/api/types.ts`. Why: the Lovable preview has no VPS, and the self-hosted build must never show fake data.
- Go code is one module in `backend/` (`cmd/minepanel`, `cmd/minepanel-agent`, `internal/panel`, `internal/agent`). The panel owns auth, permissions and PostgreSQL; only the agent touches Docker and server files. Why: one agent code path serves standalone and multi-node.
- New per-server agent routes must be added to `proxyRules` in `backend/internal/panel/servers.go` with their permission. Why: that table is the allowlist between browsers and nodes.
- The agent exposes fixed operations only; never add an endpoint that runs caller-supplied shell commands or exposes the Docker socket.
- Verify Go changes with `nix shell nixpkgs#go -c sh -c 'cd backend && go build ./... && go vet ./... && go test ./...'` (GOFLAGS=-mod=mod, GOPATH and GOCACHE under /tmp).
- No folder under `src/` may be named `server`: the bundler blocks client imports from it.
- Secrets for the VPS live only in `.env` on the VPS; never commit keys or write them into repo files.
- Browser storage holds only interface preferences (tour seen, guide hidden) through `src/lib/prefs.ts`; panel data never goes there. Why: the Go panel is the single source of truth.
- Motion is CSS only: the entrance and loading utilities in `src/styles.css` (`enter`, `stagger`, `shimmer`, `lift`) plus `src/components/motion.tsx`; add no animation library. Why: keeps the self-hosted bundle small and honours reduced-motion in one place.
- Tour steps point at `data-tour="…"` attributes; keep those when moving the elements they mark. Why: a missing target silently turns a step into a centred card.
- Surface tokens (`--card`, `--surface`, `--muted`, `--sidebar`) are translucent; anything floating uses `bg-popover` with a backdrop blur, and cards use the `panel` utility. Why: the glass look depends on it, and a translucent menu without blur is unreadable.
- Hints go through `src/components/tip.tsx` (`<Tip>`), or the `tip` prop on `Button`; icon-only buttons get one from their `aria-label` automatically. Why: Tip opens only on hover or Tab, so a closing menu never pops a hint.

- Branded images use CDN asset pointers in preview and optimized local copies under `public/images` in live mode. Why: standalone VPS deployments do not serve Lovable’s asset proxy.

- Use the bundled Solar icon adapters in `src/components/icons.tsx`, not remote icon-name lookups. Why: SSR and self-hosted panels must show icons without network-loading flashes.

- Minecraft pixel art (account faces, block tiles) is drawn in code in `src/components/pixel-art.tsx`; real player skins are fetched only when `LIVE`. Why: the demo must not send made-up names to an outside site, and a self-hosted panel must still show avatars offline.

- The BlueMap viewer is served only through `backend/internal/panel/mapview.go`: a short-lived link without the session cookie, every response sandboxed, and the iframe without `allow-same-origin`. Why: map files live in the server folder, so a planted script must never run with the panel's login.

- Whatever changes the world in use (`level-name`) or starts a server calls the agent's `ensureWorldMaps`; world regenerate and delete touch only that world's BlueMap maps. Why: BlueMap writes its map settings once and never adds a map for a world chosen later.

- The live map catches up through the agent's `map/refresh`, which sends only the fixed console commands `save-all flush` and `bluemap update <map>` for the world in use. Why: BlueMap draws from saved world files and a running server saves only every few minutes, so new terrain would stay black; BlueMap also stores piece `16,-3` as `tiles/0/x1/6/z-3.*`, one folder per digit.

- Plugin releases are ordered by `preferOwnBuild` (Go `market.go`, TS `types.ts`), and a BlueMap map's `world` is compared through `mapWorldOf`, never as a raw string. Why: BlueMap's Spigot file also loads on Paper but writes the main world as `<world>/dimensions/minecraft/overworld`; installing it and misreading that form gave one world two maps, with players on only one.

- Load Monaco only through the lazy file-editor component behind ClientOnly, bundling its workers locally and configuring the loader with the imported editor. Why: file contents must never be sent to a CDN and standalone VPS panels must not depend on a remote editor loader.

- CurseForge uses the panel’s private VPS key for API requests and transient authenticated node download requests, never browser responses or persisted add-on metadata; only official forgecdn hosts may receive the header, including redirects. Why: current CurseForge CDN downloads require authentication without exposing the key.

- Player Management reads players from the active world's own player and statistics files (`backend/internal/agent/roster.go`) and changes them only through the fixed, version-aware console commands in `roster_actions.go`, built from checked names, slots, item IDs and numbers; it needs no plugin. Why: one path works on Paper, Spigot and Purpur, and the agent never passes caller text to the console. What Minecraft has no command for (exact hunger, ping, flight without EssentialsX) is shown as unavailable, never faked.

- Minecraft item pictures are drawn in code in `src/components/players/item-icon.tsx`; the game's own icons are fetched from a public icon site only when `LIVE`, over the drawn one. Why: same offline and demo rule as player faces.
