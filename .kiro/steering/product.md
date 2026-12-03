---
inclusion: always
---

# GhostBoard Product Steering

## Vision
GhostBoard revives the classic Bulletin Board System (BBS) as an offline-first community app. Users keep reading and writing when connectivity disappears, and their posts synchronize reliably when it returns. An AI Community Digest helps them catch up afterward.

Tagline: "A resurrected BBS with offline-first posting, reliable sync, and AI-powered community digests."

## Kiroween category: Resurrection
- Revives the BBS: board-centric, text-first, low-bandwidth, asynchronous.
- Modernizes it with a PWA, IndexedDB persistence, a persistent Outbox, idempotent sync, and an AI digest.
- Solves a current problem: community announcements break when networks are unreliable.

## Positioning rules (accuracy matters)
- GhostBoard is an **offline-first PWA with a central server**. It is NOT peer-to-peer, NOT a mesh network, and devices do not connect to each other while offline.
- Offline data lives on the current device and syncs to the server when connectivity returns.
- Never describe it as a certified disaster-communication or life-safety system.
- Describe Kiro usage (Specs, Steering, Hooks, Agents, MCP) only when it exists in the repo. PBT is done with fast-check, designed and generated with Kiro CLI; do not claim Kiro's built-in Correctness feature.

## Target users and scenarios
Primary: campus clubs and student event communities. Secondary: event venues, low-bandwidth community boards, small organizations.

1. Open the app and see boards and recent posts.
2. Browse previously loaded boards and posts while offline.
3. Create a post offline; it survives a page reload.
4. Posts sync automatically after connectivity returns, with no retyping.
5. See per-post status: Pending, Syncing, Synced, Failed.
6. Generate an AI summary of recent posts.

## Priorities
Priority order: offline posting and reliable sync come before AI features and visual effects.

| Priority | Features |
|---|---|
| P0 | Board home page; post list and detail; PWA app shell; offline browsing; offline posting to IndexedDB; persistent Outbox; idempotent sync; auto-retry (startup, `online`, visibility return, manual Retry); sync status UI (Online/Offline, pending count, per-post status); public deployment |
| P1 | AI Community Digest; Ghost Mode (reduced effects, text focus); resettable demo data |
| P2 | Realtime subscriptions; full auth/profiles/roles/admin; edit/delete; attachments; DMs; push notifications |

Freeze rule: do not start P2 before all P0 pass. If under 8 hours remain before the deadline, stop non-essential P1 polish.

## MVP acceptance criteria
- At least 3 boards display on first load.
- After one online visit, the app shell opens offline.
- Previously loaded boards and posts are visible offline.
- An offline post is written to IndexedDB, shown immediately as Pending, and persists after reload.
- On connectivity recovery the post syncs and becomes Synced, and exactly one server record exists.
- A failed sync keeps the post and Outbox item and offers manual Retry.
- Status is conveyed by text and icon, never color alone.
- Layout works on narrow and desktop screens; `prefers-reduced-motion` is respected.
- AI Digest failure never blocks posting or sync.

## Non-goals (MVP)
Real-time chat, attachments, direct messages, push notifications, complex accounts, edit/delete and conflict resolution, P2P or mesh networking, certified emergency use.

## Kiroween submission requirements
- Public GitHub repo with source, assets, and run instructions.
- Root `.kiro/` committed (Specs, Steering, Hooks, Agents as actually used); never in `.gitignore`.
- Open-source LICENSE at the root and recognized in the GitHub About area.
- Working public deployed app, free for judges through 2027-01-29 13:00 PT; provide test credentials if login is needed.
- Public YouTube demo under 3 minutes showing the real running app.
- English project description and Kiro usage write-up (translate anything else).
- Category: Resurrection. Deadline: 2026-12-04 14:00 PT (2026-12-05 06:00 UTC+8). Late submissions are not accepted; click Submit, not just Save Draft.
- Judging (20% each): Potential Impact, Technological Implementation, Design, Innovation, Presentation.
