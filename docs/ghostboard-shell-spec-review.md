# Spec review: ghostboard-shell

**Reviewed:** `.kiro/specs/ghostboard-shell/{requirements,design,tasks}.md`
**Context read:** `docs/ghostboard-kiroween-plan.md`, `.kiro/steering/*.md` (present on disk), `package.json`, `tsconfig*.json`, `vite.config.ts`, `eslint.config.js`, `index.html`, `.gitignore`, `src/` (Vite starter only; `src/{app,components,db,features,lib,services,types}` are empty), installed `eslint-plugin-react-hooks` 7.1.1.
**Method:** document review only. No code, package, or spec file was changed. No command from the tasks was run, because no implementation exists. Every task checkbox is `[ ]`, which matches the empty `src/`.

---

## 1. Executive summary

The spec is thorough and mostly coherent. Scope is held well: no task adds Dexie, IndexedDB, a Service Worker, Supabase calls, Outbox logic, auth or AI code. Connectivity is described as browser state, not server reachability (Req 5.7). Seed and locally created posts carry `syncStatus: null` and a LOCAL DEMO label, so mock data is never shown as synced. The domain model (Board, Post, SyncStatus, Repository contract) is consistent across the three documents. The task graph is acyclic and every task cites requirements. The Vitest/Playwright split is sound: Vitest `include` globs cover only `tests/unit/**/*.test.ts` and `tests/properties/**/*.test.ts`, and Playwright uses `testDir: tests/e2e`.

The weaknesses are in four places:

1. **Async correctness and state ownership.** The stale-response guard is specified two different ways. React StrictMode behavior is never specified or tested. Composer state (submitting, errors) has no clear owner, and a submit that finishes after a board switch is undefined.
2. **Verifiability.** Because the e2e target is the production preview build and there is no DOM unit environment, many in-scope UI states cannot be exercised: loading, list error with Retry, submit error, submitting indicator, `SyncBadge`, live regions. Connectivity indicator behavior has no test at all.
3. **Specification precision.** "Characters" and "whitespace" are not defined (UTF-16 units versus code points; JS `trim` versus PostgreSQL `btrim`). Timestamp comparison is not defined as string or `Date`. Mobile-nav focus management and post-submit focus/announcement are not specified.
4. **Layering and tooling.** The validator lives in `features/` but is imported by the `db/` layer. Tests and test configs are not covered by any tsconfig, so they are never type-checked.

No finding blocks starting work on the foundation tasks (types, contract, validator, sorting). Several should be fixed in the documents before the UI tasks (7.x) start.

## 2. Overall readiness

**NEEDS REVISION**

Totals: 0 Critical, 11 Major, 13 Minor.

Tasks 1 to 6 can proceed after F-01, F-08 and F-09 are corrected. The UI tasks (7.x onward) and the test plan need the Major corrections first.

> **Status note:** sections 1 to 5 and 11 describe the spec as first reviewed. After two revisions, see the "Resolution status" line under each finding and section 12 for the current verdict (READY; one Minor finding, F-19, open).
## 3. Critical findings

None. No finding makes the spec unimplementable, contradicts the approved scope, or promises persistence or sync. Where an area is sound, it is listed in section 9 or noted inside the relevant finding.

## 4. Major findings

### F-01 (Major) Validator placed in `features/` but consumed by the `db/` layer

**Resolution status:** **Resolved.** requirements.md Req 9.1 and 9.9 place the validator in `src/lib/`. design.md "Layering", "Validator (`src/lib/post-validator.ts`)" and "Mock repository" import it from `src/lib`. tasks.md 3.1 creates `src/lib/post-validator.ts`, 4.2 imports it from there, and 10.2 checks that `src/features/posts/post-validator.ts` does not exist and that `src/db/` and `src/lib/` have no upward imports.

- **Affected:** `requirements.md` Req 9.1; `design.md` "Validator" and "Mock repository"; `tasks.md` 3.1, 4.2.
- **Evidence:** Req 9.1 puts validation in "pure modules" under `src/features/posts/`. Design: "`MockRepository.createPost` re-validates ... with the same `Post_Validator` used client-side". Task 4.2: `mock-repository.ts` re-validates "with `validatePostInput`". The layering in `architecture.md` is UI → features → services → repositories. `coding-standards.md` says "integrations and pure helpers in `src/lib`", and plan section 4 shows `src/lib/validators.ts`.
- **Impact:** `src/db/repositories/` imports upward from `src/features/posts/`. A future Dexie repository must copy that dependency. This is the reverse of the layering the project documents.
- **Correction:** Move the validator to `src/lib/post-validator.ts` (Req 9.1, design, tasks 3.1/3.2/3.3/4.2/7.8 paths). Keep `post-sort.ts` and `draft-store.ts` in `features/posts/`.

### F-02 (Major) Stale-response guard is specified two incompatible ways

**Resolution status:** **Resolved.** design.md "Data flow / Post load" makes the request token normative and explicitly rejects a `boardId` comparison. Property 10 and Req 7.5 are reworded to "latest issued request". tasks.md 6.1 (guard), 6.2 (property test including A -> B -> A and double Retry, and required to fail with a `boardId` check) and 7.11 (hook) implement it.

- **Affected:** `design.md` "Data flow / Post load" and Property 10; `tasks.md` 6.1, 6.2, 7.7; Req 7.5.
- **Evidence:** Design: "check if boardId still equals the boardId captured at request start" and "uses a ref holding the current boardId rather than cancellation tokens". Task 6.1: a guard that "issues request tokens and answers `isCurrent(token)`". Property 10: "reflect only the response whose requested board id equals the board id active at settle time".
- **Impact:** A board-id comparison is wrong for A → B → A and for double Retry on one board. The first A response is accepted while the second A request is still pending, so older data can land after newer data. It can also overwrite a post merged by `addPost`. The property as worded would pass an implementation with that defect.
- **Correction:** Make the token approach normative in the design. Reword Property 10 to "only the response of the latest issued request is applied", and generate sequences that include repeated ids (A, B, A) and Retry on one board.

### F-03 (Major) React StrictMode behavior is not specified or tested

**Resolution status:** **Resolved.** Req 7.8 and design.md "StrictMode correctness" specify a per-effect `cancelled` flag, reject a shared mounted ref, and fix one repository instance via the `useState` lazy initializer. tasks.md 6.3, 6.4, Property 14 (6.5), 7.7 and an e2e test on the dev server (2.2 `strict-mode-dev` project, 9.12) cover it, and checkpoint 8 runs lint early. Observation, not a defect: task 7.8 does not say where `window.__ghostboardTestHooks` is assigned. Under StrictMode the lazy initializer is invoked twice, so the assignment should not happen inside it, or the hooks could point at the discarded instance. Add one sentence to 7.8.

- **Affected:** `design.md` "Error Handling" (unmount row), "Composition root"; `tasks.md` 7.5 to 7.7, 9.x; `src/main.tsx` wraps the app in `<StrictMode>`.
- **Evidence:** Design: hooks "guard state updates with an `isMounted`/latest-request-id ref check"; the repository is created "via `useState(() => ...)` or module-level factory". No requirement, property, or task mentions StrictMode. Task 2.2 runs e2e against `vite preview` (production build).
- **Impact:**
  - StrictMode's mount, unmount, remount effect cycle only runs in development. The preview-build e2e can never see it.
  - A common `isMounted` ref that is set false in cleanup and never reset leaves boards or posts stuck on "loading" in dev.
  - The "or" between `useState` initializer and module factory is unresolved. Only a single, stable repository instance is acceptable.
  - Installed `eslint-plugin-react-hooks` 7.1.1 contains the `set-state-in-effect` rule (likely in the recommended preset used in `eslint.config.js`). Design patterns such as `setLoading(true)` at the top of an effect may fail `npm run lint`. This is not yet checked against the preset.
- **Correction:** Add an acceptance criterion: "initial data loads exactly once visibly, and no duplicate posts appear, under StrictMode double-invocation". Specify a per-effect `cancelled` flag set in cleanup (not a shared mounted ref). Fix one repository-creation pattern (a stable `useState`/`useRef` initializer in `AppProviders`). Add one test that renders under `StrictMode` (a Playwright run against `npm run dev` for that single test, or a server-render check). Add a note to task 7.6/7.7 to run `npm run lint` early to see how the hooks rules apply.

### F-04 (Major) Composer state ownership and the create-then-switch-board race are undefined

**Resolution status:** **Resolved.** Req 4.16 to 4.19; design.md state table, `composer-status.ts`, `submit-gate.ts` and the "Post creation" data flow (per-board status, gate checked after client validation, `addPost` only for the active board); tasks.md 3.10 to 3.15, 7.19, and e2e 9.6 (double submit incl. Enter) and 9.7 (submit after board switch, success and failure).

- **Affected:** `design.md` "State management strategy" row for composer draft and `PostComposerProps`; Req 4.8, 4.9, 4.10, 4.15; `tasks.md` 7.7, 7.8, 7.9.
- **Evidence:** Design table: "Composer draft per board (title/content/errors/submitting) | PostComposer fields, with the draft map held in AppShell". `PostComposerProps` has a single `submitting` and a single `submitError`. Req 4.15 preserves draft on board change but says nothing about an in-flight submit.
- **Impact:** Unspecified cases:
  - Submit on board A, switch to B before it resolves. Does B's composer show "submitting", disabled? Does A's error appear under B?
  - Does the new post get merged into B's feed? (`useBoardPosts.addPost` has no board parameter.)
  - Pressing Enter in the title input submits the form even while the button is disabled, creating a second post with a different `mutationId`.
  - Field errors for A shown while editing B's draft.
- **Correction:** State in the design: `submitting`, `fieldErrors` and `submitError` are keyed by `boardId` (or reset on board change). `addPost` takes the target `boardId` and ignores it when it is not the active board. The submit handler returns early while `submitting` is true (covers Enter). Add an acceptance criterion and an e2e case for double submit.

### F-05 (Major) Loading, error, Retry and submitting states cannot be verified by any planned test

**Resolution status:** **Resolved.** design.md Testing Strategy adds `renderToStaticMarkup` component tests (no new dependency) and the `?testHooks=1` seam. tasks.md 2.1 widens Vitest `include` to `.test.tsx`; 7.4, 7.5, 7.14, 7.15 cover SyncBadge, StatusMessage/LiveRegion, BoardNavigator, PostFeed and PostComposer states; 9.9 covers loading and list errors in the browser. Req 10.11 and 10.18 require reporting what is not covered. Limit: static-markup tests check props-to-markup, not AppShell wiring; the wiring is checked only by the e2e tests.

- **Affected:** `design.md` Testing Strategy ("UI wiring of Req 7.7 ... NOT VERIFIED"); `tasks.md` 9.1 to 9.4, 10.3; Req 3.9, 4.9, 4.10, 5.11, 5.12, 7.1 to 7.4, 7.6, 8.9.
- **Evidence:** The mock's failure and delay hooks are not reachable from Playwright ("its test hooks are not exposed"). Task 10.3 names only Req 7.7 as expected NOT VERIFIED. `syncStatus` is always `null`, so `SyncBadge` is never rendered in the running app. The mock resolves in a microtask, so "loading" is not observable.
- **Impact:** Req 3.9, 4.9, 4.10, 5.11, 5.12, 7.1 to 7.4 and 7.6 have no test. The spec says only one requirement is unverified.
- **Correction:** Use the already installed `react-dom/server` (`renderToStaticMarkup`) in the Node Vitest environment to test presentational components (`SyncBadge` all four states, `StatusMessage`, `PostFeed`/`BoardNavigator` loading/error/empty props, `PostComposer` field errors with `aria-describedby`, plain-text rendering of `<img onerror>` content). This needs no new dependency, but test files become `.test.tsx` and the Vitest `include` globs must be widened accordingly. Alternatively ask the user before adding `jsdom` and `@testing-library/react`. Update task 10.3 to list every requirement actually without coverage.

### F-06 (Major) Connectivity indicator behavior has no e2e test

**Resolution status:** **Resolved.** Req 10.12 and tasks.md 9.5 (`context.setOffline`, composer stays enabled, no persistence or sync assertions). Task 9.1 now says only that it must not assert persistence, offline persistence or sync.

- **Affected:** `tasks.md` 9.1 to 9.4; Req 5.2, 5.3, 5.5, 5.14, 10.4; `design.md` Property 11 note ("`useConnectivity` itself ... covered by the Playwright e2e suite").
- **Evidence:** Design assigns the React wrapper to Playwright, but no task in 9.x toggles connectivity. Task 9.1 says "Must not assert persistence, offline behavior, or sync".
- **Impact:** Wiring from the browser `online`/`offline` events to the Status_Bar and the "composer stays enabled while offline" rule (Req 5.14) is untested. The wording in 9.1 can be read as forbidding such a test, although Req 10.6 prohibits only offline persistence, reload persistence, sync and Service Worker claims.
- **Correction:** Add an e2e task: `context.setOffline(true)` shows OFFLINE text, the composer stays enabled and a post is added to the in-memory feed; `setOffline(false)` shows ONLINE. Name it "browser connectivity indicator" and reword 9.1 to "must not assert persistence across reload or sync".

### F-07 (Major) Accessibility behavior is under-specified and not verified

**Resolution status:** **Resolved.** Req 1.7 to 1.9 (`aria-expanded`, `aria-controls`, Escape, focus return), 4.6 (focus first invalid field), 4.8 and 7.6 (single announcement mechanism); design.md "Mobile navigation focus and the single announcement mechanism"; tasks.md 7.17, 7.18, 7.20 (computed contrast ratios), 9.3, 9.11 (reduced motion now required, focus outline, scanline `pointer-events`).

- **Affected:** Req 1.3, 2.7, 4.6, 4.8, 7.6, 8.3, 8.6; `tasks.md` 7.1, 7.4, 7.9, 9.x, 10.x.
- **Evidence:** Req 1.3 requires only "a control that the user can open and close". Req 4.6 says errors are linked with `aria-describedby`. Nothing specifies focus, `aria-expanded`/`aria-controls`, Escape to close, focus return after close, focus on the first invalid field, or any announcement of a successful post. Req 7.6 allows both a live region and `role="alert"`; task 7.2 creates `StatusMessage` roles plus a separate `LiveRegion`. No task measures the contrast in Req 8.3 or checks visible focus.
- **Impact:** Keyboard and screen-reader behavior of the mobile nav and the form will be implementer's choice and unreviewed. Double announcements are possible. Contrast and focus requirements have no completion criterion.
- **Correction:** Add acceptance criteria for: `aria-expanded`/`aria-controls` on the toggle; Escape closes and returns focus to the toggle; focus moves to the first invalid field on failed validation; a polite status announcement "Post added to {board}" on success; one announcement mechanism per message. Add a task step that checks token color pairs against 4.5:1 and 3:1 (a short script or documented calculation) and a Playwright check of `emulateMedia({ reducedMotion: 'reduce' })` plus computed focus outline. Make the reduced-motion check in 9.4 required instead of "Optionally".

### F-08 (Major) Tests and test configs are not type-checked

**Resolution status:** **Resolved.** Req 9.10; design.md "Test tooling additions"; tasks.md 2.3 adds `tsconfig.test.json` covering `tests/`, `vitest.config.ts` and `playwright.config.ts`, referenced from the root tsconfig, with a deliberate-error check. `@types/node` is to be requested from the user, not added silently.

- **Affected:** `tasks.md` 2.1, 2.2; `tsconfig.app.json` (`"include": ["src"]`); `tsconfig.node.json` (`"include": ["vite.config.ts"]`); `package.json` `build` script.
- **Evidence:** `build` is already `tsc -b && vite build`. Task 2.1 defines `typecheck` as `tsc -b`. Nothing in `tsc -b` covers `tests/**`, `vitest.config.ts`, or `playwright.config.ts`. Vitest (esbuild) and the non-type-aware ESLint config do not catch type errors.
- **Impact:** `typecheck` is a duplicate of the first half of `build` and gives false assurance for roughly 30 new test files, including fast-check arbitraries.
- **Correction:** In task 2.1 add a `tsconfig.test.json` (include `tests`, `vitest.config.ts`, `playwright.config.ts`, `types: ["node"]`), reference it from `tsconfig.json`, and keep `typecheck` as `tsc -b`. Also note that `check` should run `build` (see F-22).

### F-09 (Major) "Characters" and "whitespace" are not defined

**Resolution status:** **Resolved.** Glossary defines Whitespace (`trim()`) and Character_Count (code points via `Array.from`). Req 4.2 to 4.5 and 10.2 use them; design.md Validator and Property 3 use code-point counting with astral-plane generators; tasks.md 3.2 and 3.3 test it. requirements.md C.21 records the zero-width edge case and the future server rule. Residual: D.1 still shows `btrim(title)`, which trims spaces only; C.21 already says the server must use the same or a stricter rule, so this is a future-migration note.

- **Affected:** Req 4.2 to 4.5, 4.14, 10.2; `design.md` Property 3 and the Validator section; `requirements.md` section D.1.
- **Evidence:** Limits are "1 to 100 characters" and "1 to 2000 characters" after trim. The implementation will use Zod `.trim().min().max()`, which counts UTF-16 code units. Task 2.3 generates "unicode" strings. Section D.1 proposes the server check `char_length(btrim(title))`, which counts code points and trims only spaces. The plan's server check for `content` is `char_length(content) between 1 and 2000`, which does not trim.
- **Impact:** A title of 60 emoji passes PostgreSQL `char_length` (60) but is 120 UTF-16 units, so the client rejects it. A string of 2000 astral characters would be accepted by the server but rejected by the client. A property test with unicode input will expose this only if the oracle is defined. Whitespace-only is ambiguous for U+200B (not removed by `trim`), so a zero-width-only post would be valid.
- **Correction:** Define in Req 4.2/4.3: length is counted in Unicode code points (`[...s].length`) after `String.prototype.trim()`; whitespace is what `trim()` removes. Align Property 3's oracle, the 100/101 and 2000/2001 boundary tests, and counters (Req 4.14) with that rule. Record the zero-width limitation as an accepted edge case.

### F-10 (Major) Timestamp comparison and equal-timestamp ordering are underspecified

**Resolution status:** **Resolved.** Glossary Canonical_Timestamp (`toISOString()`); Req 3.4 (parsed epoch milliseconds, UTF-16 code-unit tiebreak), 3.12 and 10.17 (no same-millisecond order assertions); design.md `sortPosts` and Properties 1 and 2; tasks.md 3.4, 3.5, 4.3 (seed timestamps canonical), 9.4.

- **Affected:** Req 3.4, 3.5, 4.12, 3.8; `design.md` `sortPosts`, Property 2; `tasks.md` 2.3, 3.4.
- **Evidence:** `clientCreatedAt` is an "ISO 8601 UTC string". The design says "greater than or equal" and "lexicographically smaller `mutationId`" without saying whether timestamps are compared as strings or parsed. `crypto.randomUUID()` ids are random, so two posts created in the same millisecond have a random order, not newest-first.
- **Impact:**
  - String comparison is valid only for one fixed format (`...Z`, fixed milliseconds). Supabase/PostgREST returns `+00:00` offsets, so a future repository mixing formats would sort incorrectly.
  - Seed timestamps are free text.
  - An e2e test creating two posts quickly can be flaky if it asserts their order.
- **Correction:** Specify a single canonical format (`Date.prototype.toISOString()` output) in the `Post` type comment and a seed-data check. State that `sortPosts` compares parsed epoch milliseconds first, then `mutationId` by code-point comparison (not `localeCompare`). State that e2e tests do not assert the relative order of posts created within one millisecond.

### F-11 (Major) Tasks 7.7 and 7.9 are too large to review independently

**Resolution status:** **Resolved.** Former 7.7 is split into 7.11 (hook) and 7.12 (PostFeed). Former 7.9 is split into 7.16 (layout and starter replacement), 7.17 (mobile toggle), 7.18 (live region) and 7.19 (composer, drafts, status, gate). Every 7.x task now has a `Done when:` criterion.

- **Affected:** `tasks.md` 7.7, 7.9 (also 7.8, 4.2 to a lesser degree).
- **Evidence:** 7.9 covers: AppShell, header, three landmarks, default board, per-board draft map, create handler, mobile toggle with close-on-select, 768px breakpoint, rewriting `App.tsx`, rewriting `App.css`, and removing starter markup. 7.7 combines a data hook, a feed component and the origin/sync-label rendering.
- **Impact:** These two tasks carry most of the integration risk (F-02 to F-04) and have no single small completion criterion. 7.9 depends on eight tasks.
- **Correction:** Split 7.9 into (a) layout skeleton and CSS with `App.tsx` replacement, (b) board selection and mobile navigator wiring, (c) composer and draft integration. Split 7.7 into `use-board-posts` hook and `PostFeed`. Give each a one-line completion criterion (for example "lint, typecheck, build pass; feed renders for the default board").

## 5. Minor findings

### F-12 (Minor) `JSX.Element` return type and editorial residue in the design

**Resolution status:** **Resolved.** design.md "Sync badge" now declares `import type { ReactElement } from 'react'` and `SyncBadge(props): ReactElement`, and states that component return types are `ReactElement` or `ReactNode`, never `JSX.Element` (Req 9.15). The stray full-width bracket text is gone. The Property 11 paragraph uses `createConnectivityWatcher` with a fake window. tasks.md 7.2, 7.3, 7.6, 7.7, 7.10, 7.16 forbid `JSX.Element` and 10.2 searches `src/` for it.

- **Affected:** `design.md` "Sync badge", Testing Strategy (Property 11 paragraph).
- **Evidence:** `export function SyncBadge(props: SyncBadgeProps): JSX.Element;` The installed `@types/react` ^19.3 has no global `JSX` namespace. The design text for Property 11 reads "...exercised via `renderHook`-equivalent manual invocation... but since no Testing Library/jsdom is installed ...". The SyncBadge description also contains a stray full-width bracket "(（`aria-hidden`)".
- **Impact:** Copying the signature fails to compile. The unfinished sentence leaves the Property 11 test approach unclear.
- **Correction:** Omit the return annotation or use `React.JSX.Element`; rewrite the paragraph to state only the final approach (`createConnectivityWatcher` with a fake window).

### F-13 (Minor) Disabled future-capability controls are mandatory in tasks but optional in requirements

**Resolution status:** **Resolved (controls removed).** Req 5.13 now reads "SHALL render no disabled or placeholder control for AI Digest, Ghost Mode, retry sync, or any other future synchronization feature". design.md component tree carries the comment "No AI Digest, Ghost Mode, or retry-sync controls exist in this feature (Req 5.13)". tasks.md 7.6 forbids any `button` or `disabled` attribute in `StatusBar`, 7.22 asserts their absence, and 9.1 asserts no such control exists in the browser. `SyncBadge` stays the only reserved sync display.

- **Affected:** Req 5.13 ("WHERE a control ... is shown"); `requirements.md` C.17; `tasks.md` 7.4.
- **Evidence:** Task 7.4 requires "disabled 'unavailable' controls for retry sync, AI Digest, Ghost Mode".
- **Impact:** Three placeholder controls for P1/P2 features add UI and testing surface and sit near the product freeze rule. The statement in 5.8 already conveys the state.
- **Correction:** Make them optional in task 7.4, or drop them. If kept, define them as non-focusable text rather than disabled buttons.

### F-14 (Minor) Requirement 10.1 asks for unit tests of behavior that is not unit-testable under the chosen tooling

**Resolution status:** **Resolved.** Req 10.1 now says "board filtering (the pure repository and filter logic, with no UI)", and Req 10.19 plus tasks.md 9.2 cover UI board selection in Playwright (4.9 notes the split). Req 7.9 states that when listing Boards fails before any Active_Board exists, no Post_Composer renders and no draft is created. design.md Error Handling and tasks.md 7.19 (no composer without an Active_Board), 9.9 and 10.3 report Req 7.7 retention for a Board-list failure as NOT VERIFIED by e2e. Req 7.7 is verified by e2e for Post-list and `createPost` failures. Cosmetic: in requirements.md criterion 7.9 sits between 7.7 and 7.8; the numbering is out of order but all references resolve.

- **Affected:** Req 10.1 ("board selection"), 7.7; `design.md` Testing Strategy.
- **Evidence:** There is no DOM unit environment. "Board selection" is React state. Req 7.7 is phrased about the composer under any operation failure, but a list failure removes the composer (design says "even when it removes the composer from the screen").
- **Impact:** The requirement can only be met through Playwright (9.2) or by testing `draft-store.ts`. The 7.7 scenario for list failures is a property of AppShell state, which is not observable.
- **Correction:** Reword 10.1 to "board filtering" (repository) and have "board selection" refer to e2e 9.2. Reword 7.7 to "unsubmitted draft values are never discarded by a repository failure or by a board switch" and decide whether the composer remains visible when the post list fails.

### F-15 (Minor) Stored value and round trip are ambiguous for padded input

**Resolution status:** **Resolved.** Req 6.11 and design.md Property 5 compare against trimmed values; tasks.md 4.2 stores the trimmed values returned by the validator; 4.4 uses the real repository.

- **Affected:** Req 4.7, 4.13, 6.11; `design.md` Property 5; `CreatePostInput`.
- **Evidence:** The composer sends trimmed values (4.7), but the repository revalidates raw `CreatePostInput`. Property 5 requires `title` and `content` to "equal the values used to create it".
- **Impact:** If the repository stores the trimmed value and the property generator includes padded strings, the property fails.
- **Correction:** State that the repository stores the trimmed values from `validatePostInput`, and phrase Property 5 as "equal the trimmed values".

### F-16 (Minor) UUID handling and board-id reuse are not pinned down

**Resolution status:** **Resolved.** Req 2.11 fixes the five ids (`00000000-0000-4000-8000-00000000000N`, version-4 shape) and Req 2.12 requires reuse by the Dexie seed and Supabase migration. design.md "Seed data" lists all five ids and slugs. tasks.md 4.1 records them in a header comment and 4.3 asserts exact ids, the v4 regex and unique slugs. The strict-UUID concern is moot because the validator takes only title and content. Residual, informational: no spec file says how a future server orders boards (no `sort_order`); that is a later-spec item listed in section 10.

- **Affected:** Req 2.1, 4.11; `design.md` Seed data, Property 6, "Future Integration Boundaries" item 6; `tasks.md` 4.1, 2.3.
- **Evidence:** Board ids are "fixed UUID literals" that are never listed. Zod 4's `z.uuid()` enforces RFC version and variant bits; literals such as `00000000-0000-0000-0000-000000000001` fail it (use `z.guid()` or a regex). Req 2.2 order (Announcements, Campus, Events, General, Help) equals alphabetical order by name, but no `sortOrder` field exists on `Board` or the server `boards` table.
- **Impact:** The seed ids that a later migration is supposed to reuse are not recorded anywhere. A strict validator would reject them. A future server list needs an order rule.
- **Correction:** Record the five ids and slugs in the design (RFC 4122 v4-shaped literals), define the UUID check as a regex or `z.guid()`, and note in section 10 that the server can order boards by name or gain a `sort_order` column.

### F-17 (Minor) `.gitignore` gaps that tasks forbid fixing

**Resolution status:** **Resolved in the spec; not yet applied to the file.** Req 9.12 lists nine required entries and Req 9.13 forbids ignoring `.kiro/`, `docs/` or `package-lock.json`. tasks.md 2.5 (wave 0, a dependency of 2.2) adds the missing entries, adds `dist-test/` for the Test_Build output, and checks `git ls-files` for tracked env files. Note 5 in tasks.md repeats the rule. `.gitignore` itself is unchanged today (it still lacks `.env`, `test-results/`, `playwright-report/` and `dist-test/`), which is expected until task 2.5 runs. Req 9.12 and the design "Test tooling additions" list the nine entries only, without `dist-test/`; task 2.5 adds it as an extra, so this is an addition and not a conflict.

- **Affected:** `.gitignore`; `tasks.md` Notes ("No task ... edits `.gitignore`"), 2.2; `security.md`.
- **Evidence:** `.gitignore` has no `.env`, `.env.*`, `test-results/`, or `playwright-report/` entries. Running Playwright (tasks 9.x, 10.1) creates the last two.
- **Impact:** Artifacts become easy to commit by accident. The `.env` gap is a standing steering requirement, not a defect of this spec.
- **Correction:** Allow task 2.2 to add `test-results/` and `playwright-report/` (never `.kiro`). Track `.env` ignoring separately.

### F-18 (Minor) Feature hooks depend on `src/app/`

**Resolution status:** **Resolved.** design.md "Composition root" and the state table pass the repository to `useBoards(repository)` and `useBoardPosts(repository, boardId)`; only `AppShell` calls `useRepository()`. tasks.md 7.7, 7.9, 7.11 repeat the rule, and 10.2 searches for `features` importing `app`.

- **Affected:** Req 6.5; `design.md` "Composition root"; `tasks.md` 7.5 to 7.7.
- **Evidence:** `useRepository()` is defined in `src/app/repository-context.tsx`, and `use-boards`/`use-board-posts` in `src/features/` are described as calling `useRepository()`.
- **Impact:** `features/` imports from `app/`, while `app/` imports from `features/`. There is no import cycle, but the dependency direction is inverted.
- **Correction:** Pass the repository as a hook parameter (`useBoards(repository)`) from `AppShell`, or place the context in `src/lib`.

### F-19 (Minor) Test hooks are optional members on a type that production code can see

**Resolution status:** **Open (Minor).** design.md `MockRepositoryTestHooks` still declares `failNextCall?` and `delayNextCall?` as optional. tasks.md 4.2 types the factory as `PostRepository & MockRepositoryTestHooks` and 7.8 passes the repository into `installTestHooks`, so neither task makes the members required. The exposure risk is now gated (Req 6.12 to 6.16, task 7.8), so only the type question remains. Fix: drop the `?` in design.md, or state in 4.2 that the members are required.

- **Affected:** `design.md` `MockRepositoryTestHooks` (`failNextCall?`, `delayNextCall?`); `tasks.md` 4.2.
- **Evidence:** Both members are declared optional.
- **Impact:** Tests must use `?.` or `!`, and a silently skipped `?.` call lets a failure-path test assert the wrong thing.
- **Correction:** Declare them required on the type returned by `createMockRepository`. `AppProviders` provides it typed as `PostRepository` only.

### F-20 (Minor) Verification of Req 8.7 and Req 9.7 is incomplete

**Resolution status:** **Resolved.** tasks.md 10.2 searches `index.html`, `public/` and `src/**/*.css` for `http://`, `https://`, `@import` and `url(http`, and checks file naming (Req 9.7).

- **Affected:** `tasks.md` 10.2; Req 8.7, 9.7.
- **Evidence:** Task 10.2 searches `src/` only for `http://`/`https://`. `index.html` currently has no external resources (checked). No task checks file naming for Req 9.7.
- **Impact:** A later edit of `index.html` or CSS `@import` could add an external font unnoticed.
- **Correction:** Extend the search in 10.2 to `index.html`, `public/` and `src/**/*.css` (`@import`, `url(http`), and add a file listing check for naming.

### F-21 (Minor) Unlisted edge cases in the requirements

**Resolution status:** **Resolved.** Line breaks: Req 3.13, design Validator paragraph (`white-space: pre-wrap`, `overflow-wrap: anywhere`), tasks.md 7.12 (`post-feed.css`), 7.14 (reads the CSS and checks `.post-content`) and 9.4 (computed `pre-wrap`). No `maxlength`: Req 4.21, tasks.md 7.13, 7.15, 9.4 and 10.2. Counters and code-point counting: Req 4.14, 4.20, 4.22. Default board by slug: Req 2.3, design data flow, tasks.md 7.16. Tag key includes the index: tasks.md 7.12 only (an implementation detail with no requirement, which is acceptable). 1920px and a per-element bounding-box check: Req 1.4, tasks.md 9.10.

- **Affected:** Req 3.1, 3.2, 2.3, 4.1, 1.4; tasks 9.3, 9.4.
- **Evidence and gaps:**
  - Content newlines: no rule for line breaks (`white-space: pre-wrap` or not).
  - `maxlength` attributes on the inputs would make the over-limit error unreachable in the UI, but task 9.3 expects that error.
  - Duplicate tags would collide as React keys (the spec fixes post keys only).
  - The default Active_Board is "the Announcements board", but the design says "first in fixed seed order".
  - Layout is checked at 320, 375 and 1280 widths, never 1920, and `scrollWidth` alone does not reveal content clipped by `overflow-x: hidden`.
- **Correction:** Add one criterion each: preserve line breaks; no `maxlength` on the fields; tag key includes the index; select the default board by slug `announcements`; test 1920 and check that no element's bounding box exceeds the viewport.

### F-22 (Minor) `check` script omits `build`; strict-compile probe is last

**Resolution status:** **Resolved.** tasks.md 2.1 puts `build` in `check` (Req 9.11 matches); the `--strict` probe runs in checkpoint 8 and again in 10.2.

- **Affected:** `tasks.md` 2.1, 8, 10.2; Req 9.4, 9.6.
- **Evidence:** `check` runs lint, typecheck, test and test:properties. Task 10.2 is the first place `--strict` compilation is tried, after all code exists.
- **Impact:** Req 9.6 names `build`. Strict errors discovered at the end require rework across many files.
- **Correction:** Add `build` to `check`. Run the `--strict` probe in checkpoint task 8 and again in 10.2.

### F-23 (Minor) Repository contract cannot express caller-supplied `mutationId`

**Resolution status:** **Resolved.** design.md `CreatePostInput` comment and "Future Integration Boundaries" item 7, plus requirements.md C.23, document the deliberate future interface change.

- **Affected:** `design.md` `CreatePostInput`; Req 4.11.
- **Evidence:** `CreatePostInput` has `boardId`, `title`, `content` only; the repository generates the id.
- **Impact:** Acceptable for this feature. It does mean the future idempotency properties in `testing.md` ("any number of submissions of one `mutationId`") cannot be written against this contract without changing it.
- **Correction:** Keep the contract. Add a note under "Future Integration Boundaries" that the Dexie spec will add an optional `mutationId` to the input or generate it before the call, and that this is a deliberate interface change.

## 6. Requirements-to-design traceability

Refreshed against the revised `requirements.md` and `design.md`. "Thin" means the design has no dedicated text and the behavior is specified only in requirements and tasks.

| Req | Design coverage | Notes |
|---|---|---|
| 1.1 to 1.5 Shell layout | Layering, component tree, `StatusBarProps` | Thin. The 768px breakpoint, landmarks and no-overflow rule are not in the design; they appear in tasks 7.16 and 7.17 and e2e 9.3 and 9.10. |
| 1.6 Starter replacement | `src/App.tsx` composition line in Layering | Thin. Detail is in task 7.16. |
| 1.7 to 1.9 Mobile nav | "Mobile navigation focus and the single announcement mechanism" | Covered (F-07). |
| 2.1 to 2.10 Boards | `Board`, seed dataset table, `useBoards`, `BoardNavigatorProps`, Property 9 | Covered. Default board by slug stated in the data flow. |
| 3.1 to 3.3, 3.6 to 3.8, 3.11 Feed rendering | `PostFeedProps` only | Thin. Plain-text rendering, `time` element, tag omission and long-string wrapping are not in the design; they are in task 7.12. |
| 3.4, 3.5, 3.12 Ordering and timestamps | `sortPosts`, `Post.clientCreatedAt` comment, Properties 1 and 2 | Covered (F-10). |
| 3.9, 3.10 Sync badge or LOCAL DEMO | `Post.syncStatus` (null), `SyncBadge`, Data Models | Covered. |
| 4.1 to 4.5, 4.13 Composer and validation | Validator, `PostComposerProps`, Properties 3 and 4 | Covered. |
| 4.6 to 4.10, 4.14 to 4.19 Submit flow | Post creation data flow, draft store, composer status, submit gate, Properties 12 and 13 | Covered (F-04). Counters (4.14) are not in the design text, only in task 7.13. |
| 4.11, 4.12 | Mock behavior contract, Properties 5 and 6 | Covered. |
| 5.1 to 5.4 Connectivity | `useConnectivity`, `createConnectivityWatcher`, Property 11 | Covered. |
| 5.5 to 5.10 Status text | `StatusBarProps` only | Thin. Required wording (browser network state, in memory and lost on reload, no sync claims) is not in the design. Covered by tasks 7.6 and 7.22. |
| 5.13 No placeholder controls | Component tree comment in design.md | Covered (F-13). |
| 5.11, 5.12 SyncBadge | SyncBadge section | Covered (F-12 resolved). |
| 5.14 Offline composer | Testing Strategy, connectivity e2e | Covered. |
| 6.1 to 6.11 Repository | Contract, Mock behavior, Properties 5, 7, 8 | Covered. |
| 7.1 to 7.4 States | Error Handling table, `StatusMessage` | Covered. |
| 7.5 Stale responses | Data flow with request token, Property 10 | Covered (F-02). |
| 7.6 Announcements | Single announcement mechanism section | Covered. |
| 7.7 Draft retention | Error Handling, state table | Covered for Post-list and `createPost` failures. For a Board-list failure no composer renders (Req 7.9), so the requirement holds trivially and is reported NOT VERIFIED by e2e (F-14). |
| 7.8 StrictMode | "StrictMode correctness", Property 14 | Covered (F-03). |
| 8.1 to 8.10 Design system | Only contrast verification and the reduced-motion e2e test | Thin. There is no design section for tokens, scanline, icons or the no-external-resources rule. Covered by task 7.1. |
| 9.1 to 9.9 Structure | Layering, composition root | Covered. 9.4 to 9.7 are conventions with no design text. |
| 9.10, 9.11 Scripts | "Test tooling additions" | Covered. |
| 10.1 to 10.18 Tests | Testing Strategy, honesty constraints | Covered (10.1 wording fixed, F-14). |

### Newly added requirements (second revision)

Checked against the current text of all three files. "Design" is design.md, "Tasks" is tasks.md.

| Req | Design | Tasks | Coverage |
|---|---|---|---|
| 2.11, 2.12 Fixed board ids, reuse | Seed data section (five ids), Future Integration Boundaries item 6 | 4.1 (header comment), 4.3 (exact ids, v4 regex, unique slugs) | Covered. |
| 3.13 Line breaks displayed | Validator paragraph (`pre-wrap`, `overflow-wrap`) | 7.12, 7.14, 9.4 | Covered. |
| 4.20 to 4.22 Code points, no `maxlength`, counters | Validator section, form-validation e2e text | 3.1, 3.2, 3.3, 7.13, 7.15, 9.4 | Covered. |
| 6.12 to 6.16 Test hooks gating, effect install, StrictMode | Composition root "Test hooks installation", Testing Strategy "Test seam and build split" | 7.8, 7.21, 9.12, 9.13, 9.14 | Covered. |
| 7.9 No composer without an Active_Board | Error Handling table (Board-list failure row) | 7.19, 9.9, 10.3 | Covered. Draft retention for that case is NOT VERIFIED by e2e by design. |
| 9.12, 9.13 `.gitignore` entries and exclusions | "Test tooling additions" (nine entries) | 2.5, 10.2 | Covered. The design and Req 9.12 list nine entries and task 2.5 adds `dist-test/` as a tenth. |
| 9.14 No credentials committed | none | 2.5 (`git ls-files` check), 10.2 (credential search) | Task coverage only. The design has no text for it, which is acceptable for a repository rule. |
| 9.15 `ReactElement`, not `JSX.Element` | SyncBadge section | 7.2, 7.3, 7.6, 7.7, 7.10, 7.16, 10.2 | Covered. |
| 10.19 UI board selection in Playwright | Testing Strategy "Board navigation (UI selection)" | 9.2 (also 4.9 notes the split) | Covered. |
| 10.20 Normal_Build exposes no hooks | Testing Strategy "Test seam" | 9.13 | Covered. |
| 10.21 Test_Build/Normal_Build server split | Testing Strategy, "Test tooling additions" | 2.2, 9.6 to 9.9, 9.12, 9.14 | Covered. |

No new requirement lacks design or task coverage. The only gap is the one already noted for 9.14 (no design text).

No requirement is entirely absent from the design. The thin areas are presentation details (Req 1.2 to 1.5, 3.1 to 3.3, 3.7, 3.8, 3.11, 5.5 to 5.10, 5.13, all of Req 8). Adding a short "Presentation and design tokens" section to design.md would close them. This is a Minor gap, not a blocker.

## 7. Requirements-to-task traceability

Refreshed against the revised `tasks.md`. "Test" means a task that would fail if the behavior were reverted.

| Req | Implementing tasks | Tests | Gaps |
|---|---|---|---|
| 1.1 to 1.6 | 7.16, 7.6, 7.1 | e2e 9.1, 9.10 | 1.6 (starter removal) is checked only by inspection (7.16, 10.2). |
| 1.7 to 1.9 | 7.17 | e2e 9.2, 9.3 | None. |
| 2.1 to 2.10 | 4.1, 4.2, 7.10, 7.16 | 4.3, 7.14, e2e 9.1, 9.2 | None. |
| 3.1 to 3.3 | 7.12 | 7.14 (tags), e2e 9.4 | Display of author, title, content and timestamp is asserted only indirectly. |
| 3.4, 3.5 | 3.4 | 3.5, 3.6, 3.7 | None. |
| 3.6 | 7.12 | none | React key use is not tested. Minor. |
| 3.7 | 7.12 | 7.14 (escaped `<img onerror>`) | None. |
| 3.8 | 7.12 | 7.14 (`datetime`) | "Identical visible format for identical timestamps" is not tested. |
| 3.9, 3.10 | 7.12, 7.3 | 7.14, 7.4 | None. |
| 3.11 | 7.12, 7.16 | e2e 9.10 | None. |
| 3.12 | 4.1, 4.2 | 4.3 | None. |
| 4.1 | 7.13 | 7.15 | None. |
| 4.2 to 4.5 | 3.1 | 3.2, 3.3 | None. |
| 4.6 | 7.13, 7.19 | 7.15 (markup), e2e 9.4 (focus) | `onInvalid` wiring is exercised only by e2e 9.4. |
| 4.7 | 7.13, 7.19 | none direct | That the composer sends trimmed values and the Active_Board id is not asserted. Property 5 covers only the repository side. |
| 4.8 | 7.19, 7.18 | e2e 9.4 | None. |
| 4.9, 4.10 | 7.13, 7.19 | 7.15, e2e 9.6, 9.7 | None. |
| 4.11 to 4.13 | 4.2 | 4.3 to 4.6 | None. |
| 4.14 | 7.13 | 7.15 | None. |
| 4.15 | 3.8, 7.19 | 3.9, e2e 9.4 | None. |
| 4.16 | 3.12, 7.19 | 3.13, 3.14, e2e 9.6 | None. |
| 4.17 to 4.19 | 3.8, 3.10, 7.19 | 3.9, 3.11, 3.15, e2e 9.7 | None. |
| 5.1 to 5.4 | 5.1 | 5.2, 5.3 | None. |
| 5.5, 5.6, 5.8 | 7.6 | e2e 9.1 | None. |
| 5.7, 5.9 | 7.6 | none | Negative requirements ("no server reachability claim", "no last-sync or pending count") have only an inspection step in 7.6. Minor. |
| 5.10 | 7.12 | 7.14 | None. |
| 5.11, 5.12 | 7.3 | 7.4 | None. |
| 5.13 | 7.6 (optional) | none | Optional. If kept, untested. |
| 5.14 | 7.13 | e2e 9.5 | None. |
| 6.1 to 6.3 | 1.2, 4.2 | 4.3 | None. |
| 6.4, 6.5 | 1.2, 7.7 | 10.2 search only | Inspection only. |
| 6.6 to 6.11 | 4.2 | 4.3 to 4.9 | None. |
| 7.1 to 7.4 | 7.2, 7.9 to 7.12 | 7.5, 7.14, e2e 9.9 | None. |
| 7.5 | 6.1, 7.11 | 6.2, e2e 9.8 | None. |
| 7.6 | 7.2, 7.18 | 7.5 (attributes), e2e 9.4 | Loading and empty announcements through the live region are not asserted. Minor. |
| 7.7 | 7.19 | 3.9, e2e 9.9 | Board-list failure case NOT VERIFIED by e2e (design, 9.9, 10.3). |
| 7.8 | 6.3, 7.7 | 6.4, 6.5, e2e 9.12 | None. |
| 8.1, 8.2, 8.7, 8.8, 8.10 | 7.1 | 10.2 search | Inspection only. |
| 8.3, 8.6 | 7.1, 7.20 | 7.20, e2e 9.11 | None. |
| 8.4, 8.5 | 7.1 | e2e 9.11 | None. |
| 8.9 | 7.2, 7.3 | 7.4 | Icon-only controls accessible name not asserted. Minor. |
| 9.1 to 9.9 | all | 10.2 | Inspection only. |
| 9.10, 9.11 | 2.1, 2.3 | 2.3 (deliberate error), 10.1 | None. |
| 10.1 to 10.18 | 2.x, 10.1, 10.3 | n/a | See F-14 for 10.1 wording. |

Every requirement is cited by at least one task and none refers to a nonexistent requirement. Requirements with no automated test, to be listed as NOT VERIFIED under Req 10.18 unless tests are added: 1.6, 3.6, 3.8 (identical formatting), 4.7, 5.7, 5.9, 5.13, 6.4, 6.5, 6.7, 7.7 (Board-list case), 8.1, 8.2, 8.7, 8.8, 8.10, 9.x.

## 8. Task dependency assessment

Rechecked against the revised wave table.

- **Graph:** acyclic. The wave assignments are consistent with each task's `Depends on:` (spot-checked 2.3, 2.4, 3.3, 3.15, 4.4, 7.2, 7.6, 7.8, 7.12, 7.13, 7.16 to 7.19, 9.x, 10.x). The old ordering defects are fixed: `tsconfig.test.json` is in 2.3 before any test file, and the `--strict` probe is in checkpoint 8.
- **Split:** done for 7.7 and 7.9 (F-11). 7.19 is still the largest task (drafts, status, gate, submit handler, announcements) but has a concrete `Done when:`.
- **Added since the first review:** connectivity e2e (9.5), double-submit, switch and rapid-switching e2e (9.6 to 9.8), loading and error e2e (9.9), StrictMode e2e (9.12), component state tests (7.4, 7.5, 7.14, 7.15), contrast test (7.20), test seam (7.8).
- **Remaining points:**
  - The `window.__ghostboardTestHooks` assignment is now specified: task 7.8 installs it only inside a `useEffect` with a cleanup, never in the `useState` lazy initializer or during render (Req 6.15, 6.16). Resolved.
  - Task 2.2 starts three web servers across three Playwright projects: `normal-build` (preview, port 4173), `test-build` (preview of `dist-test`, port 4174) and `test-build-dev` (dev server, port 5173). The earlier name `strict-mode-dev` in F-03 refers to this last project. Each uses `reuseExistingServer: false`; three free ports are needed.
  - Task 2.5 (wave 0, a dependency of 2.2) adds the `.gitignore` entries including `dist-test/` (F-17).

## 9. Testing coverage assessment

Sound (unchanged and still true): Vitest and Playwright separation by `include` and `testDir`; strong pure-logic coverage; property tests run against real code; no test claims persistence, offline persistence or sync (Req 10.6, 10.10); lint and build run in checkpoint 8 and task 10.1.

Status of the earlier gaps:

| Required area | Status now |
|---|---|
| Board selection and filtering | Filtering: unit and property. Selection: e2e 9.2. Req 10.1 wording still mixes them (F-14). |
| Ordering incl. equal timestamps | Covered; comparison basis defined (F-10). |
| Creation, stable mutation ids | Covered (4.3 to 4.5). |
| Whitespace-only, min/max length | Covered with code-point rule (F-09). |
| Repository errors | Repository level (4.3) and UI level (9.7, 9.9). |
| Failed-submission preservation | Pure stores (3.9, 3.11), e2e 9.7 and 9.9. |
| Rapid board switching | Property 10 (6.2) and e2e 9.8. |
| Startup | e2e 9.1. |
| Mobile layout | e2e 9.2, 9.3, 9.10 including 1920px. |
| Keyboard navigation | e2e 9.2, 9.3 (Escape, focus return). Focus order is not tested. |
| Connectivity indicator | e2e 9.5. |
| SyncBadge, loading, error, submitting states | Static-markup tests 7.4, 7.5, 7.14, 7.15. |
| StrictMode | Unit and property (6.4, 6.5) and e2e 9.12 on the dev server. |
| Accessibility (contrast, focus, live regions) | 7.20 (contrast), 9.11 (focus outline, reduced motion), 7.5 (live-region attributes). |

Remaining coverage notes:

- The static-markup tests cannot detect wrong wiring in `AppShell` (for example a loading flag that is never passed). Only the e2e tests, which depend on the `?testHooks=1` seam for delay and failure, catch that.
- If Playwright browsers are not installed, all of e2e is NOT VERIFIED (task 2.2 requires asking the user before `npx playwright install`).
- Unlisted gaps are in section 7: 3.6, 3.8, 4.7, 5.7, 5.9, 5.13.

## 10. Future integration risks

These are documentation items, not defects of this feature. No migration should be created here.

1. **`title` and `tags` on the server.** Add `title text not null` and `tags text[] not null default '{}'` in a new migration. Extend the RLS insert check for title length. Mismatch risks:
   - JS `trim()` removes Unicode whitespace; PostgreSQL `btrim` removes spaces only.
   - Length is counted in UTF-16 units in the browser and code points in PostgreSQL (F-09).
   - The plan's `content` check does not trim: `char_length(content) between 1 and 2000` accepts three spaces. Use `char_length(btrim(content))` or an equivalent check so the server remains authoritative.
2. **Dexie.** Add `title` and `tags` to `LocalPost`. Keep `syncStatus` in `pending | synced | failed` and map `syncing` in memory only. Real rows never have `syncStatus: null`, so the repository mapping must replace `null` with `pending` at creation. A `tags` multi-entry index is needed only if filtering is added.
3. **Timestamps.** PostgREST returns `timestamptz` with an offset (`+00:00`). Normalize to `toISOString()` at the repository boundary or sorting breaks (F-10).
4. **Idempotency contract.** Add caller-supplied or pre-generated `mutationId` (F-23). Keep the same trim and length rules in the Zod boundary of the future Edge Function.
5. **Board ids and order.** Reuse the five seed UUIDs in the seed migration and decide how the server orders boards (F-16).
6. **`origin` and `null` status** are shell-only concepts. The spec already says they should not persist; keep that rule in the later spec.
7. **Steering update.** `architecture.md` `LocalPost` and plan sections 3.4 and 3.5 must be updated before persistence work (spec section D.8 already says so).

## 11. Recommended corrections

Do these in the spec documents before implementation, in this order:

1. Move the validator to `src/lib` and update Req 9.1, design and tasks 3.1/3.2/3.3/4.2/7.8 (F-01).
2. Make the request-token guard normative; reword Property 10 and its test sequences (F-02).
3. Define the character and whitespace rules and the timestamp format and comparison (F-09, F-10).
4. Add StrictMode criteria, the per-effect cancellation pattern and one stable repository instance (F-03).
5. Define composer state ownership per board, the submit-in-flight rule and the Enter-key guard (F-04).
6. Add accessibility acceptance criteria (focus, `aria-expanded`, announcements) and verification steps (F-07).
7. Add a `tsconfig.test.json` task step and put `build` in `check` (F-08, F-22).
8. Add test tasks: connectivity e2e, server-render component tests (widen Vitest `include` to `.test.tsx`), StrictMode, double submit, rapid switching with the delay hook (F-05, F-06, F-03).
9. Split tasks 7.9 and 7.7 and give every 7.x task a concrete pass condition (F-11).
10. Clean the minor items: design text and `JSX.Element` (F-12), optional controls (F-13), 10.1/7.7 wording (F-14), padded round trip (F-15), UUID and board ids (F-16), `.gitignore` for Playwright artifacts (F-17), hook dependency direction (F-18), required test hooks (F-19), external-resource search scope (F-20), edge-case criteria (F-21), future `mutationId` note (F-23).

After these edits, re-run this review. The spec would then be READY for implementation. (Done; see section 12.)

## 12. Post-revision readiness

**Verdict: READY** to start implementation. No Critical or Major finding is open, and no Minor finding blocks a task.

Status of all 23 findings, verified against the current text of `requirements.md`, `design.md` and `tasks.md` (second revision):

| Status | Count | Findings |
|---|---|---|
| Resolved | 22 | F-01 to F-18, F-20 to F-23 |
| Open (Minor) | 1 | F-19 |
| Partially resolved | 0 | none |
| Not applicable | 0 | none |

F-17 is resolved in the spec (task 2.5) but the `.gitignore` file itself has not been edited yet, as expected before implementation.

### Judgment calls now decided

1. **Test hooks gating.** The hooks are no longer exposed by parameter alone. Req 6.12 to 6.16 require a Test_Build (`VITE_GHOSTBOARD_TEST_HOOKS=true`) and `?testHooks=1`, installed in a `useEffect` with cleanup (task 7.8), so a Normal_Build bundle never exposes `window.__ghostboardTestHooks` (Req 6.13, 10.20; tests 7.21, 9.13, 9.14, 9.12 for StrictMode). Playwright runs three projects (task 2.2).
2. **Board-list failure and Req 7.7.** Decided as Req 7.9: no composer and no draft exist while listing Boards fails, so there is nothing to retain. Draft retention for that case is reported NOT VERIFIED by e2e (tasks 9.9, 10.3); it is verified for Post-list and `createPost` failures.
3. **Disabled placeholder controls.** Removed. Req 5.13 forbids them, and tasks 7.6, 7.22 and 9.1 enforce and test the absence.
4. **`.gitignore`.** Handled by task 2.5, which adds the missing entries and runs the tracked-env check. It never touches `.kiro/`, `docs/` or `package-lock.json`.
5. **`dist-test/` ignore entry.** Task 2.5 adds it for the Test_Build output. Req 9.12 and the design list nine entries without it, so the task adds one more than the requirement states; this is an addition, not a conflict.
6. **`onInvalid` prop.** Present in design.md and tasks 7.13 and 7.19, with a consistent data flow; wiring is tested by e2e 9.4 only. No defect.

### Remaining items (all Minor, none blocking)

- **F-19.** design.md `MockRepositoryTestHooks` still declares `failNextCall?` and `delayNextCall?` as optional; tasks 4.2 and 7.8 do not make them required. Drop the `?` in design.md or state it in task 4.2.
- **Numbering.** In requirements.md, criterion 7.9 is placed between 7.7 and 7.8. All references resolve; reorder when convenient.
- **Thin design text.** design.md has no presentation section for Req 1.2 to 1.5, 3.x rendering details, 5.5 to 5.10, 8.x or 9.14 (section 6). Tasks cover them.
- **Server board order.** No spec file says how a future server orders boards (informational, section 10).
- Requirements without an automated test are listed at the end of section 7 and must be reported as NOT VERIFIED under Req 10.18 if they stay untested.

### Real inconsistencies between the three spec files

None found beyond the F-19 optional-members mismatch, the `dist-test/` addition and the 7.9 numbering above.

### Scratch file

`docs/_sections-6-9.tmp.md` is a leftover scratch file from drafting this review. It was not deleted because the deletion was denied by permission. It is not referenced by any spec file, so it does not affect the spec. Delete it manually before committing, or ignore it; it must not be committed with the Kiroween submission.

No source, spec, package or `.gitignore` file was changed by this follow-up. Only this document was edited.