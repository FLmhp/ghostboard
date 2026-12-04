# GhostBoard — Devpost submission

**Name:** GhostBoard  
**Category:** Resurrection  
**Tagline:** A bulletin board that stays open when the internet goes away.

## Inspiration

A bulletin board used to be a place you could come back to: leave a notice, ask for help, or see who checked in. Modern feeds assume the connection is always there. GhostBoard brings back the small community BBS and makes an outage a change of status, not the end of the conversation.

## What it does

People can browse five boards and write a post without making an account. After the first load, the app can reopen offline. A post saved offline remains visible and **PENDING** after a refresh. When the connection comes back, the same post becomes **SYNCED** after the server acknowledges it. The digest groups recent notices, events, and topics, shows source titles, and labels model results **AI** or extractive summaries **LOCAL FALLBACK**. A failed digest never stops a post from being saved or synced.

## Who it's for

GhostBoard is for campus clubs, neighborhood boards, community centers, and regions with intermittent connectivity. A lost post is a lost notice: a canceled class, a moved meeting, a request for help. Reading and posting need no account, and the app makes “saved on this device” and “received by the server” visible instead of hiding the difference.

## How we built it

React and TypeScript provide the interface. Workbox keeps the app shell available offline. Dexie writes the post and outbox entry in one IndexedDB transaction. The sync engine retries with the original mutation ID; an ownership-checked Postgres RPC admits one row per mutation and echoes that ID on acknowledgement. A Supabase Edge Function uses authenticated, rate-limited requests and a Zod schema to validate the public digest. The browser can extract a digest from device data when it is offline.

## Challenges

The hardest part was deciding when it was safe to remove an outbox entry. A network error can occur after the database commits, and retrying with a new ID would duplicate a post. We kept the original ID through all retries and changed status only on a matching acknowledgement. The other challenge was handling model downtime without treating an extractive digest as AI output.

## What we learned

“Saved on this device” and “received by the server” are different promises. Showing the distinction is as important as implementing it. Property tests also found more useful retry and schema boundaries than a handful of ideal-path examples.

## Kiro usage

[Kiro Specs](../.kiro/specs/) and [Steering](../.kiro/steering/) defined the shell, offline persistence, sync invariants, and digest. Kiro CLI 3.8.1 ran the implementation and read-only reviews; a workspace Sync Reviewer agent, a lint-on-save hook, Playwright MCP, and fast-check properties are checked in. The Sync Reviewer found a rotated anonymous session that could turn an acknowledged post into terminal FAILED and an overlapping sync race; both were fixed and re-reviewed with no remaining major findings. The [review report](sync-review.md) records the actual targeted code review, lint-hook scope, and Playwright MCP evidence. Kiro powers and Kiro Crew were not used. Windows sandbox verification was supplemented by host-side commands; not all implementation or testing ran inside Kiro. The full judges' write-up is in the Devpost Additional info.

## Testing evidence

- Vitest and fast-check exercise transaction boundaries, retry schedules, actual mutation/source identity, and digest schema validation (285 unit and 26 property tests in the final host run).
- The hosted RPC was called five times with one mutation ID in each of two replays; each time the stored count remained one. A production build recovered a post from offline, through reload, to SYNCED in Chromium against the hosted database.
- The deployed Edge Function returned HTTP 200 in AI mode with `glm-4.5-flash`; its source titles come from the public rows. An earlier run with `glm-4.7-flash` also returned AI before that model became rate-limited. A repeat with the same session was rate-limited, and requests without a real session were rejected.
- Digest tests distinguish real Edge output from intentionally induced failure, and confirm posting remains available while a digest request is pending.

## URLs and submission checklist

- Source: https://github.com/FLmhp/ghostboard
- Live app: https://ghostboard-virid.vercel.app/
- Demo video: https://youtu.be/ilBaV5IYLcY (public, 2:32).
- Devpost: https://devpost.com/software/ghostboard-p9njf5

The copy, links, video, Resurrection category, gallery, and judges' write-up are entered in the Devpost draft. The final Submit click is pending; a saved draft is not a submission. Do a final signed-out check of the repo, live app, and video before submitting.
