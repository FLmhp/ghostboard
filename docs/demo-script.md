# GhostBoard — 2:30 demo

Record in a clean browser profile at the public deployment. Let the page finish its first online load so the service worker can control it. Use a short public test message. Keep account dashboards, tokens, and environment settings out of the recording.

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00–0:18 | Home and the five boards. Click Announcements, Campus, Events, General and Help. | “GhostBoard brings back the community bulletin board. The twist: you can still read and post when the connection drops.” |
| 0:18–0:43 | Open the browser's network controls, switch to Offline, and refresh. Show the board and OFFLINE status. | “The service worker can reopen the app shell. The boards and posts I've already loaded are on this device.” |
| 0:43–1:08 | On Campus, write `Demo check-in` and a short sample text, then post. Keep PENDING visible and reload. | “This is a real local save. The post is still here after a reload. PENDING means the server has not acknowledged it yet.” |
| 1:08–1:32 | Restore the network, then wait for ONLINE and the same post to show SYNCED. Show Pending 0. | “The outbox sends it when the network comes back. Retries keep the same mutation ID, so they don't create another copy.” |
| 1:32–1:57 | Generate Digest, then show IMPORTANT, EVENTS, TOPICS and the source titles. Keep the actual mode label in frame. | If AI: “This request returned a validated model result.” If LOCAL FALLBACK: “The model didn't return a usable result, so this is an extractive digest, not AI output.” |
| 1:57–2:20 | Show the README architecture, `.kiro/specs/`, and `docs/sync-review.md`. | “Dexie saves each post and its outbox item together. Kiro specs described what the app had to preserve, the sync review checked the implementation, and the property tests check retry and schema boundaries.” |
| 2:20–2:30 | Return to the synced post and the GitHub or demo URL. | “A bulletin board resurrected for unreliable networks. GhostBoard is open source.” |

If the network or provider takes longer, trim the wait, not the observed before and after states. Upload a public YouTube video under three minutes and add its real URL to the submission draft.
