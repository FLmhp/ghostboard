<img src="public/icons/icon-192.png" width="80" height="80" alt="">

# GhostBoard

GhostBoard is an offline-first bulletin board: read and post through a network outage, then sync when the connection returns.

**Kiroween · Resurrection** · [Open GhostBoard](https://ghostboard-virid.vercel.app/) · [Watch the 2:32 demo](https://youtu.be/ilBaV5IYLcY) · [Devpost](https://devpost.com/software/ghostboard-p9njf5) · [MIT](LICENSE)

Classic BBSs gave small communities a shared place to leave messages. GhostBoard revives that idea with five boards, a durable local outbox, and an optional digest of recent public activity. No account setup is required for readers or posters.

## How it works

```mermaid
flowchart LR
  UI["React board and composer"] --> DB["Dexie: IndexedDB posts and outbox"]
  SW["Service worker: cached app shell"] --> UI
  DB <--> Sync["Sync engine: retry and acknowledge"]
  Sync <--> Postgres["Supabase Auth + Postgres RPC"]
  UI --> Digest["Digest Edge Function"]
  Digest --> Postgres
  Digest --> Provider["Optional model provider"]
  DB --> Fallback["On-device extractive digest"]
  Fallback --> UI
```

- A local post and its outbox entry are written in one transaction. **PENDING** means the local save succeeded; **SYNCED** requires a matching server acknowledgement.
- Retries reuse the same mutation ID. The server rejects ownership conflicts and cannot create a second row for an acknowledged mutation.
- Repeated failures become **FAILED** instead of retrying indefinitely. Retry preserves the same saved post and mutation ID. Pulling newer server records does not overwrite unsent local posts.
- A digest never holds up posting. **AI** means a validated model result. **LOCAL FALLBACK** is an extractive summary, made from public server posts or the posts available on this device, as indicated in the panel.

## Run locally

Use Node.js 22.13+ (Node 26 in Pages CI). Without Supabase settings the app runs in local demo mode, still with IndexedDB and offline support.

```bash
npm ci
npm run dev
```

For service-worker and offline reload checks, use the production preview. Open it online once and wait for the service worker to take control before disconnecting.

```bash
npm run build
npm run preview
```

## Connect Supabase

1. Create a project and enable **Anonymous Sign-Ins** in Supabase Auth. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The latter accepts the project's **publishable** key (preferred) or legacy anon key. These values are in the client bundle; do not enter a secret or service-role key.
3. Authenticate the Supabase CLI, link your project, and deploy the database and function:

   ```bash
   npx supabase login
   npx supabase init  # once, if there is no supabase/config.toml
   npx supabase link
   npx supabase db push
   npx supabase functions deploy digest-posts --no-verify-jwt
   ```

   The gateway flag supports newer publishable keys. The function itself still verifies each caller's user session before querying posts or claiming a digest slot.
4. Optionally set `LLM_API_KEY`, `LLM_API_BASE_URL`, and `LLM_MODEL` as **Edge Function secrets** in the Supabase dashboard, or via `supabase secrets set --env-file <ignored-server-env-file>`. For BigModel, set the base URL to `https://open.bigmodel.cn/api/paas/v4` and the model to `glm-4.5-flash`. Do not prefix provider secrets with `VITE_`. With no key, the function tries the no-key Pollinations endpoint; a failed or invalid reply produces an extractive digest instead. A configured provider's failure does not send its key or request to another provider.

Vercel builds the repository at `/` with `npm run build` and the two public Supabase settings; the production site is https://ghostboard-virid.vercel.app/. The GitHub Pages workflow remains as a fallback: it builds with `GHOSTBOARD_BASE_PATH=/ghostboard/` so the assets, manifest, and service worker work under the project path. CI supplies only the public Supabase settings. Never use a catch-all rewrite for `sw.js` or assets.

## Testing

| Command | Coverage |
| --- | --- |
| `npm run check` | ESLint, TypeScript, production build, Vitest unit tests, and fast-check properties |
| `npm run test:e2e` | Chromium app flows with local persistence, offline reload, and isolated in-memory test profiles |
| `npm run test:integration` | Hosted RPC idempotency, ownership, bounds, and RLS; requires a test Supabase project configured in `.env.local` |
| `GHOSTBOARD_E2E_LIVE_SYNC=1 GHOSTBOARD_E2E_LIVE_DIGEST=1 npm run test:e2e -- --project=normal-build` | Hosted offline-to-sync recovery and browser digest failure while real posting stays available |
| `deno test supabase/functions/digest-posts` | Edge input/output, provider compatibility, safety limits and fallback |

E2E needs Chromium (`npx playwright install chromium` if not already installed). Hosted tests create disposable public posts; point them at a project you own. The Digest browser failure test deliberately intercepts the digest request; a real Edge invocation is separate evidence.

## How Kiro was used

- [Specs](.kiro/specs/) captured shell, offline, sync, and digest requirements, design, and tasks. [Steering](.kiro/steering/) set product, security, architecture, and testing constraints.
- Kiro generated the foundation and shell test-task metadata and ran read-only offline and digest spec reviews. When the Windows sandbox could not launch npm/npx, verification ran on the host without disabling the sandbox.
- The [lint hook](.kiro/hooks/lint-on-save.json), [Sync Reviewer agent](.kiro/agents/sync-reviewer.json), [review report](docs/sync-review.md), and [Playwright MCP configuration](.kiro/settings/mcp.json) are checked in. The report distinguishes what was run from what was configured.
- The Sync Reviewer found a rotated anonymous session that could turn an acknowledged post into terminal FAILED and an overlapping sync race; both were fixed and re-reviewed with no remaining major findings. The host ran 285 unit and 26 property tests, both hosted Playwright scenarios, and five hosted integration tests.
- [fast-check properties](tests/properties/) exercise stable mutation IDs, ACK safety, retry behavior, and valid digest source references across generated cases.

## Limits

- Not peer-to-peer or an emergency-alert system. Devices need the hosted backend and a working connection to exchange posts. A first load needs connectivity; clearing site data can erase unsent posts.
- Posts and pseudonyms are public. The browser stores an anonymous session, not a recoverable account. There is no edit/delete or moderation UI.
- Generating a hosted digest may send a bounded selection of public post text to the configured model provider. Digests can omit context; consult the source posts. Offline digests only have this device's data.
