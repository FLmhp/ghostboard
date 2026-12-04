# Kiroween 2026 promotion drafts

Publish the blog on a third-party platform and the social post on a public account, then add both URLs to the Devpost **Additional info** fields and select **Bonus Blog Prize** / **Social Blitz Prize** in **Sponsor / Special Prizes**. Do this before **2026-12-05 06:00 CST**. After the deadline the submission is locked.

## Blog draft

**Title:** Building GhostBoard with Kiro: specs, steering, and a reviewer agent

For Kiroween 2026 I built GhostBoard, an offline-first community bulletin board. The pitch is simple: read and post through a network outage, then sync when the connection returns.

The interesting part was not the UI. It was making “saved on this device” and “received by the server” two different, visible promises.

This post was written as part of the Kiroween 2026 hackathon.

### The problem with “it synced”

Classic BBSs gave small communities a shared place to leave notices. Modern feeds assume the connection is always there. When it isn’t, the product usually fails in one of two ways: it refuses the write, or it pretends the write succeeded.

GhostBoard keeps the local write. A post is stored together with an outbox entry in one IndexedDB transaction. The UI shows **PENDING** until the server acknowledges that exact mutation. The same mutation ID is reused across retries, so a retry after an ambiguous network failure cannot create a duplicate. Only a matching acknowledgement removes the outbox entry and changes the post to **SYNCED**.

The digest is a separate promise. Model results are labelled **AI**; an extractive summary is labelled **LOCAL FALLBACK**. A digest failure never blocks a post from being saved or synced.

### What Kiro changed

I used Kiro CLI 3.8.1 as the main development environment, with five steering documents and four specs: the shell, offline-first posting, idempotent sync, and the AI digest. Each spec had requirements, design, and tasks. The shell spec was reviewed before implementation; the other specs were reviewed before their batches.

That order mattered. The spec forced the invariants into the open before code: one Dexie transaction for the post and outbox, a stable mutation ID, and outbox deletion only after a matching server acknowledgement. Compared with vibe coding, the tasks gave me a reviewable plan and the tests mapped back to requirements instead of to whatever the code happened to do.

Steering made the biggest difference in testing and security. The testing and security documents required property tests for the outbox/ACK invariants and an ownership/RLS check; the Sync Reviewer used those documents as its resources.

### The reviewer agent earned its keep

The most useful Kiro feature was a custom, read-only Sync Reviewer agent. Its tools were `fs_read`, `grep`, and `glob`; it had no shell, write, or network access. Its scope was data loss, duplicate mutation IDs, acknowledgement handling, retry/backoff, races, and missing regression tests.

It found a rotated anonymous session that could turn an accepted post into a terminal **FAILED**, and an overlapping sync race where a queued follow-up could start a second round. I fixed both. A second review found no remaining major findings, and the host ran 285 unit tests, 26 property tests, both hosted Playwright scenarios, and five hosted integration tests.

The lint hook is checked in as `PostFileSave` with `npx eslint --fix`. Kiro CLI cannot emit IDE save events, so I exercised the command in a scratch directory and use the hook in the IDE workflow. Playwright MCP drove the real Chromium for the offline reload, PENDING-after-refresh, and SYNCED-after-reconnect checks. fast-check covers stable mutation IDs, ACK safety, retry behavior, and valid digest source references.

I did not use Kiro powers or Kiro Crew for this project. The CLI, the custom agent, specs, steering, hooks, MCP, and property tests covered the workflow. The next experiment would be a testing or security power to bundle the review rules I wrote by hand.

### What I’m taking away

“Saved here” and “received by the server” are different promises. Showing the difference is a product decision, not an implementation detail. Property-based testing found boundary cases the ideal-path tests missed. The spec made the boundaries explicit. The reviewer agent found the places where the code did not match them.

That loop — spec, implement, review, test, expose the state honestly — is the part of Kiro I want to keep.

Demo: https://youtu.be/ilBaV5IYLcY  
Code: https://github.com/FLmhp/ghostboard  
Live: https://ghostboard-virid.vercel.app/

## Social drafts

### X (under 280 characters)

```text
#KiroweenHackathon26 My favorite Kiro feature: specs + steering turned my offline-first BBS into invariants I could test—same mutation ID on retry, ACK before outbox delete. Sync Reviewer caught a rotated-session bug that could turn an acked post into FAILED. https://youtu.be/ilBaV5IYLcY
```

### LinkedIn

```text
#KiroweenHackathon26 For Kiroween 2026 I built GhostBoard: a small community BBS that stays readable and writable through a network outage.

My favorite thing about Kiro is how specs and steering make the invariants explicit before code. I wrote five steering docs and four specs (shell, offline-first posting, idempotent sync, AI digest), each with requirements, design, and tasks. The spec forced one Dexie transaction for the post and outbox, the same mutation ID across retries, and outbox deletion only after a matching server acknowledgement. Compared with vibe coding, the plan was reviewable and the tests mapped to requirements.

The best moment was the read-only Sync Reviewer agent finding a rotated anonymous session that could turn an accepted post into terminal FAILED, plus an overlapping sync race. I fixed both, the second review found no remaining major issues, and the host ran 285 unit and 26 property tests plus hosted browser checks.

The lesson: “saved on this device” and “received by the server” are different promises. Showing the difference is the product.

Demo: https://youtu.be/ilBaV5IYLcY
Code: https://github.com/FLmhp/ghostboard
Live: https://ghostboard-virid.vercel.app/
```

## Publishing checklist

- [ ] Publish the blog on a third-party platform (Dev.to, Medium, Substack, personal site). Keep it public.
- [ ] Make sure the blog says it was written as part of Kiroween 2026.
- [ ] Post the social text on X or LinkedIn. The first character must be `#KiroweenHackathon26`.
- [ ] Use the same name/profile as the Devpost submission; mismatched profiles may be disqualified.
- [ ] Add the blog URL and the social post URL to the Devpost Additional info.
- [ ] Select **Bonus Blog Prize** and/or **Social Blitz Prize** in Sponsor / Special Prizes.
- [ ] Submit before 2026-12-05 06:00 CST; after the deadline the submission is locked.
