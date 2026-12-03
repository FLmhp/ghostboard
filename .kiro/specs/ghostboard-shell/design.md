# Design Document

## Overview

`ghostboard-shell` builds the frontend foundation for GhostBoard: a responsive BBS-style application shell, a repository-abstracted data layer backed by an in-memory mock, board navigation, a post feed, a post composer with validation, honest status reporting, and a terminal-inspired design system. Everything is in-memory and resets on reload. No IndexedDB, Service Worker, Supabase, or AI code is introduced; this design reserves the seams those later specs will fill.

The design resolves the open items in `requirements.md` section "Assumptions, inconsistencies and missing information" as follows (binding for this feature):

- **Post shape**: `Post` is a shell-only superset of the future `LocalPost`. It adds `title` (required, 1-100 trimmed chars) and `tags: string[]` (read-only in this feature) and `origin`. `syncStatus` is typed `SyncStatus | null`, where `null` means "no sync backend exists for this post" (seed and locally created posts in this feature). This avoids falsely implying a queue or server. `architecture.md` and the plan's data model are updated only when a later spec actually persists `title`/`tags` (tracked, not done here).
- **SyncStatus union**: `type SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed'`, lowercase string-literal union. `syncing` is a transient, in-memory-only value never persisted by a future Dexie repository; the design calls this out at the type definition site so the mapping is explicit for the next spec.
- **Validator location**: `Post_Validator` lives in `src/lib/post-validator.ts`, not `src/features/posts/`, so `src/db/repositories/mock-repository.ts` can import it without `src/db/` depending on `src/features/` (Req 9.1, 9.9).
- **Connectivity hook location**: `src/features/sync/` (not a new `src/hooks/`), per Requirement 9.2.
- **No jsdom/Testing Library**: Vitest unit and property tests target pure modules (`post-validator`, `post-sort`, `draft-store`, `composer-status`, `submit-gate`, `mock-repository`, `connectivity` state-reducer) that run under Node with no DOM, plus presentational components rendered via `react-dom/server`'s `renderToStaticMarkup` for static markup/attribute assertions. Interactive behavior (focus movement, keyboard nav, live browser events, responsive layout, StrictMode in dev) is covered by Playwright.

## Architecture

### Layering

```
src/app/            → composition root: builds the repository instance, provides it via context, renders App_Shell
src/components/      → shared, feature-agnostic UI (StatusMessage, RetryButton, VisuallyHidden live region)
src/features/boards/ → Board_Navigator, board selectors, board-related types re-exports
src/features/posts/  → Post_Feed, Post_Composer, post sorting, submit gate, draft store, post-related hooks
src/features/sync/   → Connectivity_Monitor hook, Sync_Badge component, connectivity state reducer
src/db/repositories/ → PostRepository interface, MockRepository implementation, repository-level types
src/lib/             → Post_Validator (pure, framework-free; imported by both src/db/repositories/ and src/features/posts/)
src/types/           → Board, Post, SyncStatus, PostOrigin, DataMode, ConnectivityState, RepositoryError
src/App.tsx          → composes <AppProviders><AppShell /></AppProviders> only
```

This mirrors Requirement 9.1 exactly and matches the "Responsibilities" and "Layering" tables in `architecture.md` (UI → feature logic → services/repositories), minus the `services/` layer, which this feature does not need (no sync engine yet). The validator lives in `src/lib/` — not `src/features/posts/` — specifically so that `src/db/repositories/mock-repository.ts` can import it without `src/db/` depending on `src/features/`, keeping the dependency direction one-way (`features` → `lib`/`db`/`types`, never the reverse) per Requirement 9.9.

### Component tree

```mermaid
graph TD
  App[App.tsx] --> Providers[AppProviders: RepositoryProvider]
  Providers --> Shell[AppShell]
  Shell --> Header
  Shell --> Nav[BoardNavigator]
  Shell --> Main[Main: PostFeed + PostComposer]
  Shell --> Status[StatusBar: ConnectivityIndicator, DataModeIndicator]
  %% No AI Digest, Ghost Mode, or retry-sync controls exist in this feature (Req 5.13)
  Main --> Feed[PostFeed]
  Main --> Composer[PostComposer]
  Feed --> PostCard
  PostCard --> SyncBadge
  Nav --> BoardListItem
```

### Composition root and dependency injection

`src/app/repository-context.tsx` defines `RepositoryContext` (React context over `PostRepository`) and `useRepository()`. `src/app/AppProviders.tsx` instantiates the repository exactly once per page lifetime via `useState(() => createMockRepository(seedBoards, seedPosts))[0]` (the lazy initializer form, never called again by React even across a StrictMode double-render) and provides it. This is the **one injection point** required by Requirement 6.5, and it is also the single mechanism that satisfies the "one Post_Repository instance for the lifetime of the page" clause of Requirement 7.8: `useState`'s lazy initializer is guaranteed by React to run once per component instance, including under StrictMode's deliberate double-invocation of render (which calls the initializer function twice but keeps only the first result), so a module-level factory call is explicitly rejected as an alternative — it would create a second repository instance on StrictMode remount in some test harnesses and is not used here. Only `AppShell` (in `src/app/`) calls `useRepository()`; it passes the repository as a plain parameter to the feature hooks (`useBoards(repository)`, `useBoardPosts(repository, boardId)`), so `src/features/*` never imports from `src/app/`. No feature module imports `MockRepository` directly. \

**Test hooks installation (Req 6.12-6.16).** `AppProviders` installs `window.__ghostboardTestHooks` (the Test_Hooks_Interface, exposing the mock's `failNextCall` and `delayNextCall`) inside a `useEffect` that depends on the single repository instance. The effect returns early, installing nothing, unless **both** `import.meta.env.VITE_GHOSTBOARD_TEST_HOOKS === 'true'` (Test_Build) **and** `new URLSearchParams(window.location.search).get('testHooks') === '1'`. Its cleanup deletes the property. The hooks are never installed during render or inside the `useState` lazy initializer, because both run twice under StrictMode and have no cleanup. Under StrictMode's mount, cleanup, remount cycle, the effect installs, removes, and reinstalls, leaving exactly one interface bound to the one repository instance (Req 6.16). In a Normal_Build the variable is not `'true'`, so the property never exists, even with `?testHooks=1` (Req 6.13). The flag is a public build flag and holds no secret. A future spec swaps the factory call for a Dexie-backed repository without touching `src/features/*`.

### StrictMode correctness

React 19's `StrictMode` intentionally mounts, unmounts, and remounts every component once in development, invoking effects twice. This feature satisfies Requirement 7.8 ("finish loading, display each Post exactly once, use one repository instance") with two rules, both of which apply to every data-fetching effect (`useBoards`, `useBoardPosts`):

1. **Per-effect cancellation flag, not a shared mounted ref.** Each effect declares its own local `let cancelled = false;`, sets `cancelled = true` in its cleanup function, and checks `if (cancelled) return;` before calling `setState` in the `.then`/`.catch` handler. Because the flag is local to one effect invocation, the first (discarded) StrictMode invocation's in-flight request is cancelled by its own cleanup before the second invocation's request resolves, so results from the first invocation are never applied. A single shared `isMountedRef` that is set to `false` on unmount and never reset would stay `false` forever after the first StrictMode unmount, permanently blocking the second invocation's `setState` calls and leaving the UI stuck on "loading" — this pattern is explicitly rejected.
2. **One repository instance.** As described above, `useState`'s lazy initializer guarantees a single `MockRepository` instance survives both StrictMode render passes, so neither invocation's requests operate on different in-memory data, which would otherwise risk a Post appearing twice (once seeded in each instance) or a created Post vanishing when the discarded instance is thrown away.

Together these two rules mean: the first (discarded) effect invocation's request is always cancelled by its own cleanup, the second (kept) invocation's request always resolves against the one surviving repository instance and always sets state, so Boards and Posts finish loading exactly once and every Post renders exactly once.

### State management strategy

No global state library is introduced (Requirement 8.10). State is split by scope:

| State | Owner | Mechanism |
|---|---|---|
| Boards list, load/error state | `useBoards(repository)` hook in `src/features/boards/`, called by `AppShell` | `useState` + `useEffect` calling `repository.listBoards()`, guarded by the request-token pattern described under Data Flow; a Board or Post list failure never touches the draft map, the composer status map, or the submit gate — those are owned and changed only by their own pure helpers (Req 7.7) |
| Active board id | `AppShell` | `useState<string>` lifted above `BoardNavigator` and `PostFeed`/`PostComposer` |
| Posts for active board, load/error state | `useBoardPosts(repository, boardId)` hook in `src/features/posts/`, called by `AppShell` | `useState` + `useEffect` keyed on `boardId`, applying results only through the request-token guard (see Data Flow); `addPost(boardId, post)` merges a created Post only when `boardId` is the board the hook is currently showing |
| Composer draft per board (title/content) | `PostComposer` fields, with the draft map held in `AppShell` and updated through the pure helpers in `src/features/posts/draft-store.ts` | `useState` map keyed by `boardId`, so switching boards preserves unsubmitted input (Req 4.15) |
| Composer submitting flag, field errors, and non-field error per board | `AppShell`, held in a `ComposerStatusMap` keyed by `boardId`, updated through pure helpers in `src/features/posts/composer-status.ts` | `useState` map keyed by `boardId` (Req 4.17); never read or written for a board that is not the one the result belongs to, so a status belonging to one Board is never displayed while another Board is active |
| In-flight submission guard per board | `src/features/posts/submit-gate.ts`, a pure keyed gate (`tryBegin(gate, boardId)` / `end(gate, boardId)`) held alongside the status map in `AppShell` | `tryBegin` returns `false` (and `AppShell` skips the repository call) when that board already has a submission in flight; this is the single mechanism behind Req 4.16, and it also rejects a second Enter-key submit while disabled, since `AppShell`'s `onSubmit` handler checks the gate before any repository call, not just the DOM `disabled` attribute. The gate is consulted only after the composer's client validation has passed (see Data flow) |
| Connectivity state | `useConnectivity()` hook in `src/features/sync/` | `useState` + `useEffect` subscribing to `window.online`/`offline` |
| Data mode | Constant `'local-demo'` | No state needed; a literal constant exported from `src/types/` |

Rationale: React's built-in `useState`/`useEffect`/context is sufficient because state is shallow, locally scoped, and has no cross-cutting concerns (no undo, no persistence, no multi-tab sync) in this feature. Introducing Redux/Zustand would violate Requirement 8.10 and add complexity the feature doesn't need (YAGNI).

### Data flow

**Board load:**
```
AppShell mounts
  → useBoards(repository) calls repository.listBoards() inside an effect with a local `cancelled` flag
  → on success: if not cancelled, boards set, Active_Board defaults to the board whose slug is `announcements` (Req 2.3)
  → on Repository_Error: if not cancelled, BoardNavigator renders error + Retry (Req 7.3)
  → cleanup sets cancelled = true (StrictMode safety, see "StrictMode correctness" above)
```

**Post load (board switch or Retry), with the request-token guard (Req 7.5) as the single normative mechanism:**
```
useBoardPosts holds a ref: latestRequestId (a monotonically incrementing number, module/hook-local)
boardId changes, or Retry is pressed for the current boardId
  → increment latestRequestId, capture the new value as thisRequestId, capture the boardId this request is for
  → calls repository.listPostsByBoard(boardId)
  → in the .then/.catch, compare thisRequestId to latestRequestId.current
      - if thisRequestId === latestRequestId.current: this is the latest issued request; apply the result (success or error) to state
      - if thisRequestId !== latestRequestId.current: a newer request has since been issued (by a further board switch or a further Retry); discard this response silently, whether it resolves before or after the newer one
```
A plain `boardId` equality check (comparing the response's board id to the currently active board id) is explicitly rejected as the guard: it accepts a stale response whenever the user returns to a board they already left (A → B → A) or presses Retry twice on the same board, because both produce two in-flight requests for the same `boardId` where only the second should win. The token is the only thing compared; it does not matter whether two requests share a `boardId`.

**Post creation, including the double-submit guard and the non-active-board case:**
```
user submits PostComposer for board X (the board whose composer rendered the form)
  → PostComposer runs Post_Validator.validatePostInput({ title, content }) first (client-side, UX only)
      - if invalid: PostComposer calls onInvalid(errors); AppShell stores the field errors in X's composer status via setComposerStatus; PostComposer moves focus to the first invalid field; the gate is never touched and the repository is not called (Req 4.6)
      - if valid: PostComposer calls onSubmit(ValidPostInput) with the trimmed values
  → AppShell's onSubmit handler (X captured at submission time) calls submit-gate.tryBegin(gate, X)
      - if began is false (a submission for X is already in flight): return without calling the repository (Req 4.16). A repeated submit therefore costs at most one more client-side validation, never a second repository call
      - if began is true: set X's submitting flag true, call repository.createPost({ boardId: X, title, content })
  → on settle (success or Repository_Error), always: submit-gate.end(gate, X); set X's submitting flag false
  → on success, branch on whether X is still the Active_Board:
      - X is the Active_Board: merge the Post into the board's post list state (useBoardPosts.addPost), clear X's draft and X's non-field error (Req 4.8)
      - X is not the Active_Board (the user switched away while the submission was in flight): clear X's draft and X's non-field error, do NOT touch the currently displayed Post_Feed; the Post is retrieved normally the next time the user selects X, because MockRepository already stored it (Req 4.18)
  → on Repository_Error, branch on whether X is still the Active_Board:
      - X is the Active_Board: keep X's draft, show the non-field error "Post was not created" under X's composer (Req 4.10)
      - X is not the Active_Board: keep X's draft, store the non-field error keyed by X in the composer status map; it is displayed when the user later selects X (Req 4.19)
```
Because the draft map, the composer status map, and the submit gate are all keyed by `boardId` and updated only through their own pure helpers, a result for board X can never be read while board Y is active, and switching the Active_Board never discards or displays the wrong board's state (Req 4.17).

**Connectivity:**
```
useConnectivity() → useState(navigator.onLine) initial value (Req 5.1)
useEffect subscribes window 'online' → setState(true), 'offline' → setState(false) (Req 5.2, 5.3)
cleanup function removes both listeners on unmount (Req 5.4)
```

## Components and Interfaces

### Domain types (`src/types/`)

```ts
// src/types/board.ts
export interface Board {
  id: string;        // UUID
  slug: string;
  name: string;
  description: string;
}

// src/types/sync.ts
export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed';
// NOTE: 'syncing' is a transient, in-memory-only value. A future Dexie-backed
// repository persists only 'pending' | 'synced' | 'failed' (see architecture.md);
// the sync engine maps an in-flight item to 'syncing' without persisting it.

// src/types/post.ts
import type { SyncStatus } from './sync';

export type PostOrigin = 'mock-seed' | 'local-demo';

export interface Post {
  mutationId: string;       // UUID, generated by the repository at creation time; stable across the post's lifetime (Req 4.11). CreatePostInput has no mutationId field in this feature; a future spec that needs a caller-supplied id changes CreatePostInput deliberately (see "Future Integration Boundaries").
  boardId: string;
  authorLabel: string;
  title: string;            // 1-100 Character_Count (Unicode code points after trim)
  content: string;          // 1-2000 Character_Count (Unicode code points after trim)
  tags: string[];           // read-only in this feature; [] for newly created posts
  clientCreatedAt: string;  // Canonical_Timestamp: Date.prototype.toISOString() output (UTC, millisecond precision, ends in 'Z')
  syncStatus: SyncStatus | null; // null = no sync backend exists yet for this post
  origin: PostOrigin;
}

// src/types/connectivity.ts
export type ConnectivityState = 'online' | 'offline';

// src/types/data-mode.ts
export type DataMode = 'local-demo'; // single literal value in this feature; union left open for future modes
```

### Repository contract (`src/db/repositories/`)

```ts
// src/db/repositories/post-repository.ts
import type { Board } from '../../types/board';
import type { Post } from '../../types/post';

export type RepositoryErrorKind = 'validation' | 'not-found' | 'unavailable';

export interface RepositoryError {
  kind: RepositoryErrorKind;
  message: string;
  fieldErrors?: Partial<Record<'title' | 'content', string>>; // present when kind === 'validation'
}

export type RepositoryResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: RepositoryError };

export interface CreatePostInput {
  boardId: string;
  title: string;
  content: string;
  // No mutationId field: the repository generates it (Req 4.11). A future
  // Dexie-backed repository that needs the caller to pre-generate the id for
  // idempotent retries changes this interface deliberately; see
  // "Future Integration Boundaries" item 7.
}

export interface PostRepository {
  listBoards(): Promise<RepositoryResult<Board[]>>;
  listPostsByBoard(boardId: string): Promise<RepositoryResult<Post[]>>;
  createPost(input: CreatePostInput): Promise<RepositoryResult<Post>>;
}
```

This file imports only from `src/types/`. It never imports `@supabase/supabase-js`, `dexie`, or any browser storage API (Req 6.4), satisfying the "future integration boundary": a Dexie-backed or Supabase-backed repository implements the same `PostRepository` interface and is swapped in at the single injection point in `src/app/`.

### Mock repository (`src/db/repositories/mock-repository.ts`)

```ts
export interface MockRepositoryTestHooks {
  failNextCall: (operation: 'listBoards' | 'listPostsByBoard' | 'createPost', kind: RepositoryErrorKind) => void;
  delayNextCall: (operation: 'listBoards' | 'listPostsByBoard' | 'createPost', ms: number) => void;
}

export function createMockRepository(
  seedBoards: Board[],
  seedPosts: Post[],
): PostRepository & MockRepositoryTestHooks;
```

`failNextCall` and `delayNextCall` are **required** members of `MockRepositoryTestHooks`, so every mock repository instance returned by `createMockRepository` always has both. They belong to the mock's test-hook interface only. The production `PostRepository` contract (`listBoards`, `listPostsByBoard`, `createPost`) does not include them, and no feature code depends on them. The hook object is exposed on `window` (as `window.__ghostboardTestHooks`) only under the Req 6.12-6.16 gating (Test_Build and `?testHooks=1`, installed by `AppProviders` in an effect), never in a Normal_Build.

Behavior contract:
- Holds boards and posts in closed-over arrays (module-internal state per instance, not module-level singletons, so tests can create independent instances).
- `listPostsByBoard` and `createPost` return **deep copies** of stored posts (Req 6.10) — a `clonePost` helper performs a structured clone (`structuredClone` or a manual spread that also copies the `tags` array) before returning, so callers mutating a returned object cannot corrupt repository state.
- `createPost` re-validates `title`/`content` with the same `Post_Validator` used client-side, independent of what the UI already checked (Req 4.13); on failure returns `{ ok: false, error: { kind: 'validation', message, fieldErrors } }` and does not add a post.
- `createPost` on a `boardId` not present in `seedBoards`/created boards returns `{ ok: false, error: { kind: 'not-found', message } }` and creates nothing (Req 6.6).
- On successful creation: generates `mutationId` via `crypto.randomUUID()`, sets `authorLabel: 'GUEST'`, `tags: []`, `origin: 'local-demo'`, `syncStatus: null`, `clientCreatedAt: new Date().toISOString()` (Req 4.11, 4.12). The `mutationId` is never reassigned after creation.
- Test hooks (`failNextCall`, `delayNextCall`) queue a one-shot override consumed by the next matching operation call, supporting Req 6.8/6.9 without polluting the public `PostRepository` interface (production code never calls the hooks).

### Seed data (`src/db/repositories/seed-data.ts`)

- 5 boards with these fixed UUID literals (Req 2.11): Announcements `00000000-0000-4000-8000-000000000001`, Campus `...0002`, Events `...0003`, General `...0004`, Help `...0005` (same `00000000-0000-4000-8000-00000000000N` prefix). The ids and slugs are reused unchanged by the later Dexie seed data and Supabase seed migration (Req 2.12). Slugs `announcements`, `campus`, `events`, `general`, `help`, in that fixed order (Req 2.1, 2.2). `help` is seeded with zero posts to keep the empty state reachable (Req 2.9). The empty board must be one of Campus, Events, General, or Help, and `announcements` must hold at least one post (Req 2.10).
- 15-25 fictional posts distributed across the remaining boards; at least one post has `tags.length >= 1` and at least one has `tags.length === 0`; `origin: 'mock-seed'` on all seed posts; `syncStatus: null`; fictional campus/club content only, no real personal data.

### Validator (`src/lib/post-validator.ts`)

```ts
import { z } from 'zod';

export interface PostInput {
  title: string;
  content: string;
}

export interface ValidPostInput {
  title: string;   // trimmed
  content: string; // trimmed
}

export type FieldErrors = Partial<Record<'title' | 'content', string>>;

export type ValidationResult =
  | { valid: true; value: ValidPostInput }
  | { valid: false; errors: FieldErrors };

export function validatePostInput(input: PostInput): ValidationResult;
```

Implementation counts Character_Count as `Array.from(value.trim()).length` (Unicode code points after trimming Whitespace from both ends only). It does not normalize newlines: each `\n` counts as one code point, a CRLF pair counts as two, and newlines are stored exactly as entered (Req 4.20). `PostComposer` does not set the native `maxlength` attribute, because it counts UTF-16 units and would conflict with code-point validation. It shows a visible counter per field with the current Character_Count and the limit, and the validator remains the authoritative check (Req 4.21, 4.22). `PostCard` renders `content` with CSS `white-space: pre-wrap` and `overflow-wrap: anywhere` so line breaks display and long unbroken strings wrap (Req 3.11, 3.13). Zod's default UTF-16-length `.min()`/`.max()` are not used for the length bounds; a `.refine()` step (or a hand-written check before/instead of `.min()`/`.max()`) enforces the 1-100 and 1-2000 code-point bounds so that strings containing astral-plane characters are measured the same way the design's boundary tests expect. Custom error messages state the limit. This same function is called by `PostComposer` (client-side UX) and by `MockRepository.createPost` (authoritative check), satisfying Req 4.2-4.5 and 4.13 with one shared implementation rather than duplicated logic. The module lives in `src/lib/`, not `src/features/posts/`, specifically so `src/db/repositories/mock-repository.ts` can import it without creating a `db → features` dependency (Req 9.1, 9.9); `PostComposer` imports the same module from `src/features/posts/`, so `features → lib` is the only direction in play.

### Draft store (`src/features/posts/draft-store.ts`)

```ts
export interface Draft { title: string; content: string }
export type DraftMap = Readonly<Record<string, Draft>>; // keyed by boardId

export function getDraft(drafts: DraftMap, boardId: string): Draft;
export function setDraft(drafts: DraftMap, boardId: string, draft: Draft): DraftMap;
// Returns a map with the board's draft cleared only when the result is ok.
// Any error result (validation, not-found, unavailable) returns the same drafts unchanged,
// regardless of whether boardId is the current Active_Board (Req 4.18, 4.19).
export function applyCreateResult(
  drafts: DraftMap,
  boardId: string,
  result: RepositoryResult<Post>,
): DraftMap;
```

Pure and React-free so Requirement 7.7 is testable under Node. List failures never call these helpers, so they cannot alter a draft.

### Composer status store (`src/features/posts/composer-status.ts`)

```ts
export interface ComposerStatus {
  submitting: boolean;
  fieldErrors: FieldErrors;
  submitError?: string;
}
export type ComposerStatusMap = Readonly<Record<string, ComposerStatus>>; // keyed by boardId

export function getComposerStatus(statuses: ComposerStatusMap, boardId: string): ComposerStatus;
export function setComposerStatus(
  statuses: ComposerStatusMap,
  boardId: string,
  status: ComposerStatus,
): ComposerStatusMap;
// Derives the next status map from a settled createPost result for boardId:
// ok  -> submitting: false, fieldErrors: {}, submitError: undefined (Req 4.8)
// not-ok (kind 'validation') -> submitting: false, fieldErrors from the error, submitError unchanged
// not-ok (other kinds)       -> submitting: false, fieldErrors unchanged, submitError set (Req 4.10, 4.19)
// Only the entry for boardId changes; every other board's status is returned unchanged,
// satisfying Req 4.17 regardless of which board is the Active_Board when the result arrives.
export function applySubmitResult(
  statuses: ComposerStatusMap,
  boardId: string,
  result: RepositoryResult<Post>,
): ComposerStatusMap;
```

Pure and React-free, parallel to `draft-store.ts`. `AppShell` reads `getComposerStatus(statuses, activeBoardId)` to render the active board's composer only; a status for an inactive board is held but never rendered until that board becomes active.

### Submit gate (`src/features/posts/submit-gate.ts`)

```ts
export type SubmitGate = Readonly<Record<string, true>>; // set of boardIds with a submission in flight

export function tryBegin(gate: SubmitGate, boardId: string): { gate: SubmitGate; began: boolean };
// began: false and gate unchanged when boardId is already in the set (Req 4.16).
// began: true and gate returned with boardId added otherwise.
export function end(gate: SubmitGate, boardId: string): SubmitGate;
// Removes boardId from the set; a no-op (same gate) if boardId was not present.
```

Pure and React-free. This is the single mechanism behind the double-submit guard (Req 4.16): `AppShell`'s `onSubmit` handler calls `tryBegin` before any repository call (the composer has already validated and passed only valid input), so a second Enter-key submission, a second click, or any other repeated trigger while `began` was `true` and `end` has not yet been called for that `boardId` is ignored outright, never reaching the repository a second time.

### Post sorting (`src/features/posts/post-sort.ts`)

```ts
export function sortPosts(posts: readonly Post[]): Post[];
```

Pure function: returns a new array sorted by `clientCreatedAt` descending — comparing `Date.parse(a.clientCreatedAt)` epoch-millisecond values, never a string/lexicographic comparison of the timestamp itself — with ties (equal epoch-millisecond values) broken by `mutationId` ascending using UTF-16 code-unit comparison (`a.mutationId < b.mutationId`, never `localeCompare`) (Req 3.4). Does not mutate its input.

### Connectivity hook (`src/features/sync/use-connectivity.ts`)

```ts
export function useConnectivity(): ConnectivityState;
```

Wraps `navigator.onLine` plus `online`/`offline` listeners as described in Data Flow. Exposed from `src/features/sync/` per the resolved assumption.

### Sync badge (`src/features/sync/SyncBadge.tsx`)

```ts
import type { ReactElement } from 'react';

export interface SyncBadgeProps {
  status: SyncStatus;
}
export function SyncBadge(props: SyncBadgeProps): ReactElement;
```

A lookup table maps each of the 4 `SyncStatus` values to a fixed `{ label: string; Icon: LucideIcon }` pair (e.g. PENDING/Clock, SYNCING/RefreshCw, SYNCED/CheckCircle2, FAILED/AlertTriangle), rendered as an `aria-hidden` icon plus a text label, never color alone (Req 5.11, 5.12, 8.9). Component return types in this design are `ReactElement` or `ReactNode`, imported with `import type` from `react`, never the global `JSX.Element` (Req 9.15).

### Feature components (presentational contracts)

```ts
// src/features/boards/BoardNavigator.tsx
interface BoardNavigatorProps {
  boards: Board[];
  activeBoardId: string | null;
  loadState: 'loading' | 'error' | 'ready';
  error?: RepositoryError;
  onSelectBoard: (boardId: string) => void;
  onRetry: () => void;
}

// src/features/posts/PostFeed.tsx
interface PostFeedProps {
  activeBoard: Board | null;
  posts: Post[];
  loadState: 'loading' | 'error' | 'ready';
  error?: RepositoryError;
  onRetry: () => void;
}

// src/features/posts/PostComposer.tsx
interface PostComposerProps {
  activeBoard: Board;
  draft: { title: string; content: string };
  onDraftChange: (draft: { title: string; content: string }) => void;
  // The composer validates first. Invalid input is reported through onInvalid and
  // never reaches onSubmit; AppShell stores the errors per board (setComposerStatus).
  onInvalid: (errors: FieldErrors) => void;
  // Called only with trimmed, valid input. AppShell then runs the SubmitGate tryBegin
  // and calls the repository (Req 4.16).
  onSubmit: (input: ValidPostInput) => Promise<void>;
  status: ComposerStatus; // { submitting, fieldErrors, submitError } for activeBoard only (Req 4.17); see composer-status.ts
}

// src/features/sync/StatusBar.tsx (co-located under features/sync since it shows connectivity + data mode)
interface StatusBarProps {
  connectivity: ConnectivityState;
  dataMode: DataMode;
}
```

Per the Responsibilities table in `architecture.md`, these components render and delegate: no IndexedDB, Supabase, or retry logic appears inside them. All repository calls happen in hooks (`useBoards`, `useBoardPosts`) or in `AppShell`'s handlers, not inside presentational components.

## Data Models

This feature's data lives only in memory, owned by the `MockRepository` instance created at the composition root. There is no database schema in this feature; the shapes below are the TypeScript domain types from `src/types/` (already shown under Components and Interfaces) plus the fixed shape of the seed dataset.

### Entity relationship

```mermaid
erDiagram
  BOARD ||--o{ POST : contains
  BOARD {
    string id
    string slug
    string name
    string description
  }
  POST {
    string mutationId
    string boardId
    string authorLabel
    string title
    string content
    string_array tags
    string clientCreatedAt
    string syncStatus
    string origin
  }
```

- `Post.boardId` references `Board.id`. The `MockRepository` enforces this reference at `createPost` and `listPostsByBoard` time by returning a `not-found` error for any unknown `boardId` (Property 7); there is no foreign-key constraint mechanism because there is no database, so the repository itself is the only enforcement point in this feature.
- `Board` has no `createdAt` in the shell model (Requirement note A.11); the future Supabase `boards` table's `created_at` default is irrelevant here.
- `Post.syncStatus` is always `null` in this feature (no sync backend exists yet); the type stays `SyncStatus | null` so the UI (`SyncBadge`) and the future sync engine do not need a shape change later.
- `Post.tags` is read-only in this feature: seed posts may have 0-5 tags of 1-24 characters each (a seed-data convention, not a validator-enforced rule in this feature); the `Post_Composer` never writes tags, so every created post gets `tags: []`.

### Seed dataset shape

Fixed at module load in `src/db/repositories/seed-data.ts`, never mutated directly (only read to initialize a `MockRepository` instance):

| Board slug | Fixed order position | Posts seeded |
|---|---|---|
| `announcements` | 1 (default Active_Board) | at least one, mixed tags (Requirement 2.10) |
| `campus` | 2 | several |
| `events` | 3 | several |
| `general` | 4 | several, includes the "zero tags" example |
| `help` | 5 | zero posts (keeps the empty state reachable per Requirement 2.9; the empty board is one of Campus, Events, General, or Help, never Announcements) |

Total seed posts: 15-25, fictional campus/club content, no real personal data, consistent with `security.md`'s data-minimization rule.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Reflection on redundant properties

Before finalizing, redundant candidates were merged:
- Req 4.11 ("stable mutationId") and Req 6.11 ("creation round-trip") both assert that a created post is retrievable with matching identity fields; merged into Property 5 (round-trip) plus Property 6 (uniqueness/shape), since round-trip already implies the mutationId is preserved across the list call.
- Req 4.12's fixed derived fields (`authorLabel`, `tags`, `origin`, `syncStatus`) are folded into Property 6 rather than four separate properties, since they are all facts about one created Post checked in one assertion.
- Req 2.4 (board filter) and Req 7.5 (stale-response discard) are kept separate: one is about a pure filter function's output set, the other is about which of two racing async results wins — different mechanisms, not implied by each other.
- Property 12 (submit gate), Property 13 (per-board draft/status isolation) and Property 14 (StrictMode) are new mechanisms with no overlap among themselves or with Properties 1-11: the gate is about call admission, the draft/status map is about which entries change, and StrictMode is about which of two racing effect invocations writes state. None of the three is implied by another.

### Property 1: Sort idempotence and permutation independence

*For any* array of Posts, sorting it once and sorting the result again SHALL produce an array with the same element order, and sorting any permutation of that array SHALL produce the same resulting order.

**Validates: Requirements 3.4, 3.5**

### Property 2: Sort respects timestamp-then-id ordering

*For any* array of Posts, every element at index `i` in the sorted result SHALL have a `clientCreatedAt` whose parsed epoch-millisecond value is greater than or equal to that of the element at index `i+1`, and when two adjacent elements share the same epoch-millisecond value, the earlier one SHALL have the smaller `mutationId` under UTF-16 code-unit comparison (not locale-aware collation).

**Validates: Requirements 3.4**

### Property 3: Validator accepts exactly the in-range, non-blank inputs

*For any* title string and content string, `validatePostInput` SHALL report the title valid if and only if its Character_Count (Unicode code points after trimming Whitespace) is between 1 and 100, and SHALL report the content valid if and only if its Character_Count is between 1 and 2000; whitespace-only or empty values SHALL always be rejected with a field-specific error, and over-limit values SHALL always be rejected with a field-specific error that states the limit. The generator for this property includes strings composed of code points outside the Basic Multilingual Plane so that code-point counting, not UTF-16-unit counting, is what gets exercised.

**Validates: Requirements 4.2, 4.3, 4.4, 4.5**

### Property 4: Invalid input never reaches the repository's stored data

*For any* invalid `PostInput` (whitespace-only, empty, or exceeding the length limit on either field) submitted to `MockRepository.createPost` for an existing board, the call SHALL return a `Repository_Error` of kind `validation` and the board's post list SHALL be unchanged (same length and same set of `mutationId`s) before and after the call.

**Validates: Requirements 4.13**

### Property 5: Post creation round-trips through the repository

*For any* valid title, valid content, and existing board id, calling `createPost` and then `listPostsByBoard` for that board id SHALL return a list containing exactly one Post whose `mutationId` matches the created Post's `mutationId`, and whose `boardId` equals the input board id and whose `title` and `content` equal the Whitespace-trimmed values of the input (not the raw, possibly padded, input strings).

**Validates: Requirements 6.11**

### Property 6: Created posts have a fresh unique id and correct derived fields

*For any* valid title, valid content, and existing board id, the Post returned by `createPost` SHALL have a `mutationId` matching the UUID format, distinct from every `mutationId` already present in the repository before the call, and SHALL have `authorLabel === 'GUEST'`, `tags.length === 0`, `origin === 'local-demo'`, and `syncStatus === null`.

**Validates: Requirements 4.11, 4.12**

### Property 7: Unknown board id is rejected without side effects

*For any* UUID that does not match an existing board id, calling `createPost` or `listPostsByBoard` with that id SHALL return a `Repository_Error` of kind `not-found`, and SHALL NOT change the total number of Posts held by the repository.

**Validates: Requirements 6.6**

### Property 8: Repository results are defensive copies

*For any* Post returned by `listPostsByBoard` or `createPost`, mutating the returned object or its `tags` array SHALL NOT change the value returned by a subsequent call for the same board or post.

**Validates: Requirements 6.10**

### Property 9: Board filter returns exactly that board's posts

*For any* set of Posts spanning multiple boards and any board id, filtering that set by the board id SHALL return every Post whose `boardId` equals the given id and no Post whose `boardId` differs.

**Validates: Requirements 2.4**

### Property 10: Only the latest issued post-list request is ever applied

*For any* finite sequence of post-list requests issued in order (each caused by a board switch or a Retry, including sequences that revisit the same board id, such as A → B → A, or press Retry more than once on the same board id) and *for any* order in which their responses resolve (including an earlier request resolving after a later one), the Post_Feed state after all promises settle SHALL equal the result of applying only the response belonging to the request issued last; every other response, whether it shares a `boardId` with the last request or not, SHALL be discarded. A guard that compares a response's `boardId` to the board id active at settle time is insufficient and is explicitly excluded by this property, because it accepts a stale response whenever two requests in the sequence share a `boardId` (e.g. the first A response in A → B → A) — the request-token mechanism described under Data Flow is the only implementation this property is written against.

**Validates: Requirements 7.5**

### Property 11: Connectivity state tracks the latest browser event

*For any* finite sequence of simulated `online`/`offline` browser events dispatched after the hook mounts, the hook's reported `ConnectivityState` after each event SHALL equal `'online'` or `'offline'` matching that event, and after unmount, dispatching further events SHALL have no observed effect because both listeners were removed.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

### Property 12: The submit gate admits at most one in-flight submission per board

*For any* board id and *for any* sequence of `tryBegin`/`end` calls for that board id, at most one `tryBegin` call SHALL report `began: true` between any call that reports `began: true` and the matching `end` call for that board id; calls for a different board id SHALL never affect this count. Equivalently, calling `tryBegin` twice for the same board id without an intervening `end` SHALL report `began: false` on the second call.

**Validates: Requirements 4.16**

### Property 13: Composer draft and status updates never cross boards

*For any* `DraftMap`, *for any* `ComposerStatusMap`, and *for any* board id, applying `setDraft`, `applyCreateResult`, `setComposerStatus`, or `applySubmitResult` for that board id SHALL change the entry for that board id only — every other board id's entry in the resulting map SHALL be reference-equal or value-equal to its entry in the input map — regardless of which board is the Active_Board when the function is called.

**Validates: Requirements 4.17, 4.18, 4.19**

### Property 14: StrictMode double-invocation produces exactly one applied result

*For any* sequence of two overlapping effect invocations that simulate a StrictMode mount/unmount/remount cycle (the first invocation's cleanup — setting its local `cancelled` flag — always runs before the second invocation's request resolves, but the two requests may resolve in either order relative to each other), the data-fetching logic SHALL call `setState` exactly once with the result belonging to the second (surviving) invocation, and SHALL never call `setState` with the result belonging to the first (cancelled) invocation.

**Validates: Requirements 7.8**

## Error Handling

| Boundary | Failure | Handling |
|---|---|---|
| `listBoards()` | `Repository_Error` (e.g. `unavailable` via test hook) | `BoardNavigator` shows the error message and a Retry button that re-invokes `listBoards()` (Req 7.3) |
| `listPostsByBoard(boardId)` | `Repository_Error` | `PostFeed` shows the error message and a Retry button that re-invokes for the current `boardId` only (Req 7.4); guarded by the same request-token guard as success responses (see Data Flow / Property 10) |
| `createPost(input)` client-side validation | Invalid `PostInput` | `PostComposer` shows per-field errors next to each field, wires each via `aria-describedby`, moves focus to the first invalid field, keeps entered values, never calls the repository (Req 4.6). The composer reports the errors through `onInvalid(errors)` and `AppShell` stores them per board; validation runs before the submit gate, so the gate is never begun for invalid input and needs no release |
| `createPost(input)` repository-side | `Repository_Error` of kind `validation` (should not normally occur if client validation matches, but the shared validator guarantees they agree) or `unavailable`/`not-found` (e.g. injected in tests, or a race where the active board was removed — not possible with static seed data, but handled defensively) | For the submitting board X: `PostComposer` keeps the entered title/content unchanged and shows a non-field error stating the Post was not created, whether or not X is still the Active_Board (Req 4.10, 4.19); the submit gate for X is released |
| Any repository operation (`listBoards`, `listPostsByBoard`, `createPost`) | Any `Repository_Error` | The draft map and the composer status map live in `AppShell` and are changed only by `draft-store.ts` and `composer-status.ts` helpers, each keyed by `boardId`. A list failure never touches either map, even when it removes the composer from the screen. A `createPost` failure leaves the draft of its board unchanged and only sets that board's `submitError`. Only a successful `createPost` clears the draft and status of its own board (Req 7.7). **Board-list failure and the composer:** the Post_Composer needs an Active_Board (its submit button names the board, Req 4.1), and the Active_Board is chosen only after Boards load. While `listBoards` has failed there is no Active_Board, so `AppShell` renders no Post_Composer and creates no draft entry for any Board (Req 7.9); no draft exists to retain, and the draft map is untouched by the failure, so Req 7.7 holds trivially for this case. Because no composer is on screen, a Playwright test cannot observe retention for a Board-list failure: that case is **NOT VERIFIED by e2e** and is covered only by the unit-level guarantee that list failures never call `draft-store.ts` or `composer-status.ts`. Req 7.7 is verified by e2e for a Post-list failure (composer stays rendered) and for a `createPost` failure |
| Unmount or StrictMode-discarded invocation of a data-fetching effect | N/A (no AbortController needed for an in-memory mock with no real I/O) | Each effect invocation declares its own local `cancelled` flag, set to `true` only in that invocation's cleanup, and checks it before calling `setState`; a shared `isMountedRef` that never resets is explicitly rejected because it would permanently block the second StrictMode invocation (see "StrictMode correctness") |
| Unmount of `useConnectivity` | N/A | `useEffect` cleanup removes both `online` and `offline` listeners unconditionally (Req 5.4), independent of success/failure |

All error paths funnel through the single `RepositoryError` shape (`kind` + `message`), so `BoardNavigator` and `PostFeed` share one error-rendering pattern (`StatusMessage` component in `src/components/`) rather than bespoke per-feature error UI. Each message is announced through exactly one mechanism (Req 7.6). Loading and empty text is rendered as plain text without a live role in `StatusMessage`; its announcement happens only through the shared polite live region (`LiveRegion`, see below). Error text is rendered with `role="alert"` and is never also written to the live region. No `role="status"` is used.

### Mobile navigation focus and the single announcement mechanism

`AppShell` holds the Board_Navigator's open/closed boolean and a `ref` to the toggle button:

- The toggle button's `aria-expanded` reflects the boolean; `aria-controls` is the navigation panel's `id` (Req 1.7).
- Opening the panel does not move focus (the toggle remains focused); closing it, whether by Escape (Req 1.8) or by activating a Board on a narrow viewport (Req 1.9 and 2.7), always calls `.focus()` on the toggle button ref in the same event handler that sets the boolean to closed, so exactly one focus target is defined for every close path.
- A `keydown` listener scoped to the open panel (attached while open, removed on close/unmount, mirroring the `useConnectivity` cleanup pattern) checks for `Escape` and triggers the same close-and-refocus handler used by Board activation; there is one close function, called from two input paths.

For Req 7.6's "exactly one of these two mechanisms" rule: `AppShell` keeps a single current-message slot that is either rendered inside the polite live region (`src/components/LiveRegion.tsx`, `aria-live="polite"`) or inside the `role="alert"` `StatusMessage`, never both for the same event. Loading-complete, empty-state-shown, and post-added events write to the live-region slot; any `Repository_Error` write to the alert slot. The two slots are visually and structurally separate elements that always exist in the DOM (so assistive technology has them registered before content changes), and only one of the two is given non-empty text at a time.

## Testing Strategy

### Unit tests (Vitest, `tests/unit/`, Node environment, no DOM for pure-logic tests; `react-dom/server` for presentational-component tests, still no jsdom)

Targets pure logic, plus presentational components rendered through `renderToStaticMarkup` (no jsdom/Testing Library needed for asserting static markup, attributes, and text):
- `post-validator.test.ts` (imports from `src/lib/post-validator.ts`): valid title/content, empty, whitespace-only, boundary Character_Counts 100/101 and 2000/2001 counted as Unicode code points after trim, including strings with code points outside the Basic Multilingual Plane, field-specific error messages naming the limit.
- `post-sort.test.ts`: fixed example cases for descending epoch-millisecond order and UTF-16 code-unit `mutationId` tiebreak; does not duplicate the property test's coverage, just anchors a couple of concrete orderings for readability.
- `mock-repository.test.ts`: seed board count/order/names/slugs are exactly as specified (Req 2.1, 2.2); the Announcements board has at least one seeded Post (Req 2.10) and at least one non-Announcements board has zero seeded Posts (Req 2.9); creating a post with valid input succeeds and returns the expected derived fields including a repository-generated `mutationId` (Req 4.11); creating with an unknown board id returns `not-found`; creating with invalid input returns `validation` and does not alter stored posts; `failNextCall`/`delayNextCall` test hooks work for each operation and each error kind; returned posts are copies (a focused example alongside the property test); every stored `clientCreatedAt`, including seed values, is a Canonical_Timestamp (Req 3.12).
- `draft-store.test.ts`: for each `RepositoryError` kind, `applyCreateResult` leaves every draft unchanged regardless of whether the board is active (Req 4.18, 4.19); an ok result clears only the submitted board's draft; `setDraft` for one board does not alter another board's draft.
- `composer-status.test.ts`: `applySubmitResult` sets `submitError` (not `fieldErrors`) for non-validation errors and clears status for an ok result, for the target board only; a status for one board is never affected by an update to another board's status (Req 4.17).
- `submit-gate.test.ts`: a second `tryBegin` for a board id already begun reports `began: false` and leaves the gate unchanged until `end` is called for that board id; concurrent gates for different board ids are independent (Req 4.16).
- `connectivity-state.test.ts`: a small pure reducer/function (`reduceConnectivityEvent(event) => ConnectivityState`) extracted from the hook so the state-transition logic itself is testable without mounting a hook; the hook wiring (listener attach/detach) is covered by the property test using mocked `window.addEventListener`/`removeEventListener` spies, still in Node (jsdom is not required because `window`/event listener mocks are hand-rolled fakes, not a DOM).
- `sync-badge.test.tsx`: `renderToStaticMarkup(<SyncBadge status="pending" />)` (and `syncing`/`synced`/`failed`) each assert the visible text label (PENDING/SYNCING/SYNCED/FAILED) and that the icon element carries `aria-hidden`, covering Req 5.11/5.12/8.9 without a DOM test environment.
- `status-message.test.tsx`: `renderToStaticMarkup` for the loading, error-with-Retry-button, and empty-state props of `StatusMessage`/`BoardNavigator`/`PostFeed` presentational contracts, asserting the visible text, that the error variant carries `role="alert"`, that the loading and empty variants carry no live role, and that `LiveRegion` renders `aria-live="polite"` (Req 7.1-7.4, 7.6). `PostComposer`'s submitting-indicator text and disabled submit button, and its field-error text wired to `aria-describedby`, are asserted the same way (Req 4.6, 4.9).
- A StrictMode-shaped unit test (`strict-mode-effects.test.ts`) exercises the "two overlapping effect invocations" sequence described in Property 14 directly against the extracted effect logic (not by mounting React), asserting `setState` is called exactly once with the surviving invocation's result, for both possible resolution orders.

### Property tests (fast-check, `tests/properties/`)

One fast-check test per design property above, each configured for a minimum of 100 runs and tagged with the property number and text, e.g.:

```ts
// Feature: ghostboard-shell, Property 1: Sort idempotence and permutation independence
fc.assert(fc.property(postArrayArbitrary, (posts) => { ... }), { numRuns: 100 });
```

Arbitraries needed: a `postArbitrary` (valid `Post` shape, including UUID-ish `mutationId` strings, Canonical_Timestamp strings, arbitrary `tags`), a `postArrayArbitrary`, a `postInputArbitrary` covering the full space of title/content strings (including empty, whitespace-only, strings with astral-plane code points, boundary-Character_Count, and over-limit strings) so Property 3/4 exercise the validator and repository against the same distribution. Properties 5-8 instantiate a fresh `createMockRepository` per run so iterations are isolated. Property 10 generates a request/response sequence directly (board ids per request, a resolution-order permutation, including sequences that repeat a board id) and drives it against the request-token guard logic extracted from `useBoardPosts`, rather than real timers, keeping the test deterministic and fast; the generator must include at least one sequence shaped like A → B → A and one with two Retries on the same board id, since those are exactly the cases a plain `boardId` comparison gets wrong. Property 11 dispatches synthetic events through captured listener callbacks rather than real `window` dispatch; the hook's internal subscribe/unsubscribe logic is tested by extracting it into a small class/closure (`createConnectivityWatcher(windowLike)`) that `useConnectivity` wraps, and the property test calls `createConnectivityWatcher` directly with a fake `window`-shaped object exposing `addEventListener`/`removeEventListener`/`onLine`, fully exercising Property 11 without React or a DOM; `useConnectivity` itself (the thin React wrapper) is then covered by the Playwright e2e suite, where a real browser is available. Property 12 generates random interleavings of `tryBegin`/`end` calls per board id. Property 13 generates random sequences of map operations across multiple board ids and checks non-target entries for structural equality. Property 14 generates the two possible resolution orderings of the StrictMode-shaped invocation pair described above.

### E2E tests (Playwright, `tests/e2e/`)

- **Startup**: app loads, Header and Status_Bar render, Announcements board is active by default (selected by slug `announcements`) and its feed shows at least one Post rather than the empty state (Req 2.10), boards list matches the fixed 5-board order. Selecting a board seeded with zero Posts shows the empty state (Req 2.6, 2.9).
- **Board navigation (UI selection)**: activating a Board in the Board_Navigator updates the Active_Board, the Post_Feed, and `aria-current`; on a narrow viewport, selecting a board closes the navigator panel and returns focus to the toggle button (Req 1.9, 2.7, 10.19). This is separate from the Vitest filtering tests (`mock-repository.test.ts` and Property 9), which cover the pure repository and filter logic with no UI (Req 10.1).
- **Mobile navigation keyboard behavior**: on a narrow viewport, opening the panel sets `aria-expanded="true"`; pressing Escape closes it, sets `aria-expanded="false"`, and returns focus to the toggle button (Req 1.7, 1.8).
- **Post creation**: fill composer, submit, new post appears in the feed without reload, fields clear; submitting invalid input shows field errors, moves focus to the first invalid field, and does not add a post.
- **Double submit**: using the Mock_Repository's delay injection, submit once, then submit again (including via Enter in the title input) before the first resolves; assert that exactly one Post with that title appears in the DOM and the feed's Post count grows by one (Req 4.16). The oracle is the number of Posts added in the DOM, not a repository call count, because the repository is not observable from the browser.
- **Submit-after-board-switch**: using delay injection, submit on board A, switch to board B before it resolves, then switch back to A; assert the Post appears for A and no non-field error or draft leaks into B's composer (Req 4.18, 4.19).
- **Rapid board switching / repeated Retry**: using delay injection with different delays per call, switch A → B → A quickly (or press Retry twice on one board) and assert the final Post_Feed content matches the latest request only (Req 7.5).
- **Loading and list-error states**: using delay and failure injection (exposed to Playwright only in a Test_Build with `?testHooks=1`, see "Test seam" below), assert the Board_Navigator/Post_Feed loading text appears, and that a `not-found`/`unavailable` injected failure shows the error message and Retry button, and that Retry recovers (Req 7.1-7.4). For Req 7.7: a Post-list failure and a `createPost` failure keep the composer on screen, so the test asserts the entered draft survives. A Board-list failure leaves no Active_Board and no composer on screen, so retention there is **NOT VERIFIED by e2e** and is reported as such per Req 10.18.

- **Test seam and build split (Req 6.12-6.16, 10.20, 10.21).** The test hooks exist only when both conditions hold: the build is a Test_Build (`VITE_GHOSTBOARD_TEST_HOOKS` is `true`) and the URL contains `testHooks=1`. Tests that need failure or delay injection run against a Test_Build. `playwright.config.ts` sets `VITE_GHOSTBOARD_TEST_HOOKS=true` for both the dev server and the preview server that serve those tests (the preview server is started after a build made with the same variable). The acceptance test for Req 10.20 loads a Normal_Build production output (default `npm run build`) with `?testHooks=1` and asserts `window.__ghostboardTestHooks` is `undefined`. A second check in a Test_Build without `?testHooks=1` asserts the property is also absent. A StrictMode check in the Test_Build dev server asserts exactly one interface is installed after the mount, cleanup, and remount cycle. The seam exposes only in-memory mock behavior and holds no secret.
- **Form validation**: boundary and whitespace cases at the UI level (one or two representative cases; exhaustive boundary coverage already lives in the Vitest/property suites). The test also asserts the title input and content textarea have no native `maxlength` attribute and that each visible counter shows the code-point count and limit (Req 4.14, 4.21, 4.22).
- **Mobile viewport layout**: at a 375px-wide viewport, `document.documentElement.scrollWidth` does not exceed the viewport width; at a 1280px-wide viewport, the navigator renders as a persistent sidebar; also checked at 1920px.
- **Connectivity indicator**: `context.setOffline(true)` shows OFFLINE text and icon and the Post_Composer remains enabled and can create a Post in memory; `context.setOffline(false)` shows ONLINE; the test does not assert persistence across reload or synchronization (Req 5.2, 5.3, 5.14, 10.12).
- **Reduced motion**: `page.emulateMedia({ reducedMotion: 'reduce' })` then assert animations, transitions, and scanline motion are disabled (computed style or absence of the animation class) (Req 8.5, 10.15).
- **StrictMode**: one test runs the app via `npm run dev` (the only mode where `<StrictMode>` double-invokes effects) instead of the preview build, and asserts the default board's Posts render exactly once with no duplicate `mutationId`s in the DOM (Req 7.8, 10.14).
- Per `testing.md`/steering, run against `npm run build` + `npm run preview` is preferred when a Service Worker is involved; this feature has none, so most Playwright tests target the preview server, except the StrictMode test above, which must target the dev server specifically and is documented as the one exception.

### Design token contrast and focus verification

Task reporting (not a design-time computation) records the contrast ratio of every Design_Tokens pair named in Req 8.3 (body text on background and on surface, focus ring on background, non-text borders on background) using the standard relative-luminance formula, and states NOT VERIFIED for any pair not computed, per Req 10.16. This is a documentation/task step, not a new test file.

### Test tooling additions required by this feature's tasks

Per `testing.md`, these scripts/configs do not exist yet and must be added by the task that first needs them:
- `package.json` scripts: `typecheck`, `test` (`vitest run tests/unit`), `test:properties` (`vitest run tests/properties`), `test:e2e` (`playwright test`), `check`.
- `vitest.config.ts` (or `vite.config.ts` test block) scoped to `tests/unit` and `tests/properties`, Node environment (no jsdom); its `include` globs cover both `.test.ts` and `.test.tsx` so the `renderToStaticMarkup`-based component tests are collected.
- `playwright.config.ts` targeting `tests/e2e`, with servers built and started for two profiles: a Test_Build profile (`VITE_GHOSTBOARD_TEST_HOOKS=true`, applied to both the dev and preview servers) and a Normal_Build profile (variable unset) used for the Req 10.20 test; the StrictMode test uses the dev-server exception noted above.
- `.gitignore` setup entries (Req 9.12, 9.13): `node_modules/`, `dist/`, `.env`, `.env.*`, `!.env.example`, `test-results/`, `playwright-report/`, `playwright/.cache/`, `coverage/`. It never ignores `.kiro/`, `docs/`, or `package-lock.json`.
- `tsconfig.test.json` including `tests/**/*`, `vitest.config.ts`, and `playwright.config.ts`, with `types: ["node"]`, referenced from the root `tsconfig.json`; `npm run typecheck` runs `tsc -b` against the full project reference graph so it covers `src/`, `tests/`, `vitest.config.ts`, and `playwright.config.ts` in one command (Req 9.10), distinct from and in addition to what `npm run build`'s `tsc -b && vite build` already covers for `src/`.
- `npm run check` runs lint, `typecheck`, `build`, unit tests, and property tests, in that order (Req 9.11); `build` is included so a strict-mode or bundler-only type error cannot slip past `check`.
- No new dependency is required: `vitest`, `fast-check`, and `@playwright/test` are already installed (per `package.json`); `fake-indexeddb` is not needed because no IndexedDB code exists in this feature.

### Honesty constraints carried into tests

- No test claims or asserts reload persistence, offline persistence, synchronization, or Service Worker behavior (Req 10.6); this feature has none of those.
- Tests mock only external boundaries (clock via a fixed/injectable `Date`, randomness via a seedable UUID source or by asserting UUID *shape* rather than a fixed value, and browser `online`/`offline` events); `Post_Validator` and `MockRepository` logic itself is exercised directly, never replaced by a stub (Req 10.8).
- Req 10.10 compliance rule: if any single test claims or asserts a behavior prohibited by Req 10.6 (offline persistence, reload persistence, synchronization, Service Worker), the task report records the whole suite as non-compliant with 10.6, not partially compliant. Before reporting, the task author reviews every test name and assertion in `tests/` against Req 10.6. A test that fails this review is removed or rewritten, not reworded to pass.
- If Playwright's browser binaries are not installed in the execution environment when tasks run, the task report states **NOT VERIFIED** with that reason rather than claiming a false pass (Req 10.9).

## Future Integration Boundaries

This section documents, without implementing, exactly where later specs plug in — satisfying Requirement 6 ("so Dexie can replace the mock without UI refactoring") and the "Future database and local schema updates" section of requirements.md:

1. **Swapping the repository**: `offline-first-posting` implements a `DexiePostRepository` satisfying the same `PostRepository` interface and changes only the factory call inside `src/app/AppProviders.tsx`. No component in `src/features/*` changes.
2. **SyncStatus becoming real**: once an Outbox exists, `syncStatus` on a `Post` transitions from always-`null` to real `pending`/`syncing`/`synced`/`failed` values driven by the sync engine; the `SyncBadge` component and its lookup table require no changes, since it already renders all four values.
3. **Title/tags schema catch-up**: before any spec persists `Post` to Dexie or Supabase, it must add `title`/`tags` to `architecture.md`'s `LocalPost` type and to the plan's `posts` table (with the `title` length check and `tags` count/length checks proposed in requirements.md section D), and write the corresponding Supabase migration — never a manual-only schema edit.
4. **origin field**: `origin` is a shell-only, non-persisted concept; the future Dexie repository is expected not to persist it, and the design recommends posts loaded from Dexie or Supabase simply never have `origin: 'mock-seed'` (that value is reserved for this feature's seed data only).
5. **Connectivity hook reuse**: `useConnectivity()` as designed here (browser-event-driven, no knowledge of sync) is reused unchanged by the sync engine, which treats its output as a hint only (per `architecture.md`'s "`navigator.onLine` is a hint; the actual request result decides").
6. **Board id stability**: the fixed seed UUIDs and slugs in `seed-data.ts` are chosen so a future Supabase seed migration can reuse the same UUIDs, letting locally created demo posts reference boards that also exist on the server once sync is introduced.
7. **`mutationId` generation moves to the caller**: in this feature `MockRepository.createPost` generates `mutationId` and `CreatePostInput` has no such field (Req 4.11). The idempotent-sync design needs the client to generate and reuse one stable `mutationId` per post across retries, so a future spec adds an optional (or required) `mutationId` to `CreatePostInput` and changes `MockRepository`/`DexiePostRepository` to accept a caller-supplied id instead of always generating one. This is a deliberate, documented interface change, not an oversight in this design.
