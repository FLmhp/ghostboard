# Implementation Plan: ghostboard-shell

## Overview

This plan implements the in-memory GhostBoard shell in TypeScript, bottom-up: domain types and repository contract, test tooling (including a type-checked `tests/` tree), pure logic (validator in `src/lib`, sorting, draft store, composer status store, submit gate, request-token guard, cancellable-load helper, connectivity watcher), the Mock_Repository, UI components, composition, and finally component-state tests, e2e tests, and acceptance verification. Nothing here adds persistence, Service Workers, Supabase, or AI code.

Conventions used by every task:

- Each task lists `Depends on:` (task IDs that must be finished first), `Files:` (deliverables), `_Requirements:_`, and `Done when:` (a concrete, observable completion criterion).
- Test sub-tasks are NOT marked optional. `testing.md` requires tests before core logic is done, and the approved scope lists tests as required.
- Honesty rule: a task that runs a command records the command and its real result. If it cannot run (for example Playwright browsers missing), the result is reported as **NOT VERIFIED** with the reason. Failing assertions are never removed, weakened, skipped, or commented out.
- No new dependency is added. Needed packages (`react`, `react-dom`, `zod`, `lucide-react`, `vitest`, `fast-check`, `@playwright/test`) are already installed. Component state tests use `react-dom/server` (`renderToStaticMarkup`), not jsdom. Ask the user BEFORE adding anything else (for example `jsdom`, `happy-dom`, `@testing-library/react`, `fake-indexeddb`, `@types/node`). None is planned. Downloading Playwright browser binaries is not a package.json change, but ask the user before running `npx playwright install`.
- Use PowerShell-compatible commands only. Prefer `--run` style single execution for tests. Never start dev servers or watchers from a task; Playwright's `webServer` config starts the preview server and the dev server itself.
- Layering rules for every source task (Req 9.9): files in `src/db/` and `src/lib/` never import from `src/features/`, `src/components/`, or `src/app/`. Feature hooks receive the repository as a parameter. Only `src/app/` calls `useRepository()`.
- Do not enable `"strict": true` in `tsconfig.app.json` in this feature (tracked as a separate change). Write code that is strict-clean, and verify with a temporary `--strict` compile in tasks 8 and 10.2.
- Test files that assert post order never depend on the relative order of two Posts created within the same millisecond (Req 10.17).
- React component return types are `ReactElement` or `ReactNode`, imported with `import type` from `react`. The global `JSX.Element` is never used (Req 9.15).
- Build profiles: a Test_Build has `VITE_GHOSTBOARD_TEST_HOOKS` set to `true`. A Normal_Build leaves it unset or not `true` and is the default. `window.__ghostboardTestHooks` exists only when the build is a Test_Build AND the URL has `?testHooks=1`. It is installed in a `useEffect` with a cleanup function, never during render or in a `useState` lazy initializer (Req 6.12-6.16).
- Post length is counted in Unicode code points after trimming only the start and end. Newlines are neither normalized nor stripped, and no native `maxlength` attribute is set (Req 4.20-4.22).

## Tasks

- [x] 1. Domain types and repository contract
  - [x] 1.1 Create domain type files
    - Create `src/types/board.ts` (`Board`), `src/types/sync.ts` (`SyncStatus` union with the transient-`syncing` comment), `src/types/post.ts` (`Post`, `PostOrigin`; comment on `clientCreatedAt` states it is a Canonical_Timestamp from `toISOString()`; comment on `mutationId` states it is repository-generated), `src/types/connectivity.ts` (`ConnectivityState`), `src/types/data-mode.ts` (`DataMode`, plus an exported `LOCAL_DEMO_MODE` constant).
    - String-literal unions only, no `enum`. Use `import type`.
    - Depends on: none
    - Files: `src/types/board.ts`, `src/types/sync.ts`, `src/types/post.ts`, `src/types/connectivity.ts`, `src/types/data-mode.ts`
    - Done when: `npm run build` compiles with the new files and none imports from outside `src/types/`.
    - _Requirements: 3.9, 3.10, 3.12, 5.1, 5.11, 6.2, 9.1, 9.5_

  - [x] 1.2 Create the repository contract
    - Create `src/db/repositories/post-repository.ts` with `RepositoryErrorKind`, `RepositoryError`, `RepositoryResult<T>`, `CreatePostInput` (no `mutationId` field), and `PostRepository` (`listBoards`, `listPostsByBoard`, `createPost`).
    - Imports only from `src/types/`. No `dexie`, `@supabase/supabase-js`, or browser storage API.
    - Depends on: 1.1
    - Files: `src/db/repositories/post-repository.ts`
    - Done when: `npm run build` passes and a search of the file shows imports only from `src/types/`.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 9.1, 9.4, 9.5, 9.9_

- [x] 2. Test tooling (scripts, configs, type-checked tests, shared helpers)
  - [x] 2.1 Add Vitest config and npm scripts
    - Create `vitest.config.ts` (Node environment, no DOM environment, `include` limited to `tests/unit/**/*.test.{ts,tsx}` and `tests/properties/**/*.test.{ts,tsx}`, `oxc: { jsx: { runtime: 'automatic' } }` so `.test.tsx` files compile). Vite 8 uses Oxc for JS/JSX transforms, so this Oxc setting replaces the originally planned `esbuild: { jsx: 'automatic' }`; esbuild options are ignored with a warning ("Both esbuild and oxc options were set").
    - Edit `package.json` scripts only: add `typecheck` (`tsc -b`), `test` (`vitest run tests/unit`), `test:properties` (`vitest run tests/properties`), `test:e2e` (`playwright test`), `check` (lint, typecheck, build, test, test:properties, in that order). `npm` runs scripts through `cmd` on Windows, so `&&` inside `package.json` works, but it is not valid in Windows PowerShell 5.1 when typed directly. Keep `check` inside `package.json` only and document PowerShell usage as running `npm run check`. Do not add `npm-run-all`. If the sequence cannot be expressed without a new dependency, ask the user.
    - Depends on: none
    - Files: `vitest.config.ts`, `package.json`
    - Done when: `package.json` lists the five new scripts, `check` contains `build`, and `npx vitest run --passWithNoTests` exits 0.
    - _Requirements: 9.6, 9.11, 10.1, 10.3_

  - [x] 2.2 Add Playwright config
    - Create `playwright.config.ts`: `testDir: 'tests/e2e'`, `chromium` projects, fixed ports.
    - Playwright 1.65 exposes `webServer` only at the top level. Configure one top-level `webServer` array with three entries (normal preview 4173, test-build preview 4174, test-build dev 5173). Projects select their server through `testMatch`/`testIgnore` and `use.baseURL`; no project-level `webServer` is added.
    - Project `normal-build` (default profile, Normal_Build): a `webServer` entry on fixed port 4173 that runs `npm run build` and then `vite preview`, with `VITE_GHOSTBOARD_TEST_HOOKS` set to `false` through the `webServer` `env` option so a value inherited from the shell cannot leak in. Its `testIgnore` matches `**/*.test-build.spec.ts` and `strict-mode.spec.ts`.
    - Project `test-build` (Test_Build, preview server): a `webServer` entry on fixed port 4174 that builds into a separate output directory `dist-test` with `VITE_GHOSTBOARD_TEST_HOOKS=true` (use `vite build --outDir dist-test` directly so `tsc -b` does not run concurrently with the other build) and serves it with `vite preview --outDir dist-test`. Its `testMatch` is `**/*.test-build.spec.ts`.
    - Project `test-build-dev` (Test_Build, dev server): a `webServer` entry on fixed port 5173 running the Vite dev server with `VITE_GHOSTBOARD_TEST_HOOKS=true`, because React StrictMode double-invokes effects only in development. Its `testMatch` is `strict-mode.spec.ts`. Playwright starts every server, never a task.
    - Both Test_Build servers (dev and preview) set the variable the same way, and the Normal_Build server sets it to `false` (Req 10.21). Every `webServer` uses `reuseExistingServer: false`, so a stale server built with another profile cannot be reused.
    - Document in a comment at the top that the Normal_Build preview is the default for the main suite, the Test_Build is used only by specs that need failure or delay injection, and the dev server is the StrictMode exception.
    - Check whether Playwright browsers are installed. If not, do not install silently: record "e2e NOT VERIFIED: browsers missing" and ask the user whether to run `npx playwright install chromium`.
    - Depends on: 2.1, 2.5
    - Files: `playwright.config.ts`
    - Done when: `npx playwright test --list` loads the config without error (it needs no browser), the file defines the three projects with their ports and `env` values as described, and the missing-browser reason is recorded as NOT VERIFIED if browsers are absent. Project-to-file matching is re-checked in tasks 9.6 and 9.13.
    - _Requirements: 6.12, 6.13, 6.14, 10.4, 10.9, 10.14, 10.15, 10.20, 10.21_

  - [x] 2.3 Add tsconfig.test.json so typecheck covers tests and configs
    - Create `tsconfig.test.json` including `tests/**/*`, `vitest.config.ts`, and `playwright.config.ts`, with `types: ["node"]` and the same JSX and strictness flags as `tsconfig.app.json` (follow the pattern in `tsconfig.node.json`). Reference it from the root `tsconfig.json` `references` array.
    - If `@types/node` is not installed, do not add it silently: ask the user.
    - Depends on: 2.1, 2.2
    - Files: `tsconfig.test.json`, `tsconfig.json`
    - Done when: `npm run typecheck` exits 0 and a deliberately wrong type in a scratch file under `tests/` makes it fail (then the scratch file is removed).
    - _Requirements: 9.10_

  - [x] 2.4 Create shared test arbitraries and clock helper
    - Create `tests/properties/arbitraries.ts` with `postArbitrary` (UUID-shaped `mutationId`, Canonical_Timestamp `clientCreatedAt` strings, 0-5 tags), `postArrayArbitrary`, and `postInputArbitrary` covering empty, whitespace-only, unicode including code points outside the Basic Multilingual Plane, boundary Character_Counts (100/101, 2000/2001), and over-limit strings.
    - Create `tests/unit/helpers/fixed-clock.ts` that fakes only `Date`/randomness boundaries (no logic mocking).
    - Depends on: 1.1, 2.3
    - Files: `tests/properties/arbitraries.ts`, `tests/unit/helpers/fixed-clock.ts`
    - Done when: `npm run typecheck` passes with both files present and the arbitraries produce at least one astral-plane string in a 100-sample draw.
    - _Requirements: 10.2, 10.3, 10.8_

  - [x] 2.5 Ensure .gitignore entries and no tracked secrets
    - Read the existing `.gitignore` first. Add only the missing entries from this list and keep existing lines: `node_modules/`, `dist/`, `.env`, `.env.*`, `!.env.example` (after `.env.*`), `test-results/`, `playwright-report/`, `playwright/.cache/`, `coverage/`. Also add `dist-test/`, the Test_Build output directory used by 2.2.
    - Never add `.kiro/`, `docs/`, or `package-lock.json`, or any path under them. If the file already ignores one of them, remove only that line and report it.
    - Run `git ls-files` and report whether any `.env` or `.env.*` file other than `.env.example` is tracked. Do not stage, commit, or rewrite history. Create no `.env` file and write no credential value anywhere in this feature.
    - Depends on: none
    - Files: `.gitignore`
    - Done when: a search of `.gitignore` shows all nine required entries plus `dist-test/`, no line naming `.kiro`, `docs`, or `package-lock`, and the tracked-env check output is recorded.
    - _Requirements: 9.12, 9.13, 9.14_

- [x] 3. Pure logic: validator, sorting, draft store, composer status, submit gate
  - [x] 3.1 Implement Post_Validator in `src/lib`
    - Create `src/lib/post-validator.ts` exporting `PostInput`, `ValidPostInput`, `FieldErrors`, `ValidationResult`, `validatePostInput`, and `countCharacters(value)`. Character_Count is `Array.from(value.trim()).length` (Unicode code points, trimming the start and end only), title 1-100, content 1-2000. Do not rely on Zod's UTF-16 `.min()`/`.max()` for the length bounds; enforce them with `countCharacters` (for example in a `.refine()`). Do not normalize or strip newlines: an interior `\n` counts as one code point, an interior `\r\n` as two, and returned values keep newlines exactly as entered. Error messages name the limit. Do not create `src/features/posts/post-validator.ts`. The file imports nothing from `src/features/`, `src/components/`, or `src/app/`.
    - Depends on: 1.1
    - Files: `src/lib/post-validator.ts`
    - Done when: `npm run build` passes, the file contains no import from `features`, `components`, or `app`, and it exports `countCharacters` for reuse by the composer.
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.20, 4.22, 9.1, 9.9_

  - [x] 3.2 Write unit tests for Post_Validator
    - Cover valid input, empty, whitespace-only, 100/101 title and 2000/2001 content boundaries after trim, boundaries using code points outside the Basic Multilingual Plane (for example 100 emoji accepted, 101 rejected), a zero-width-only value (U+200B) treated as non-blank per the documented edge case, trimmed output values, and error messages stating the limit. Also cover newline handling: an interior `\n` counts as one code point, an interior `\r\n` counts as two, interior newlines are returned unchanged, only leading and trailing Whitespace is trimmed, and `countCharacters` agrees with the validator.
    - Run `npm run test` and record the real result.
    - Depends on: 2.3, 3.1
    - Files: `tests/unit/post-validator.test.ts`
    - Done when: the file passes under `npm run test` and fails if `Array.from(...)` is changed to `.length` or if `\r\n` is normalized to `\n`.
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.20, 10.1, 10.2_

  - [x] 3.3 Write property test for validator range acceptance
    - **Property 3: Validator accepts exactly the in-range, non-blank inputs**
    - **Validates: Requirements 4.2, 4.3, 4.4, 4.5**
    - Minimum 100 runs. Oracle counts code points after `trim()`. Generator includes astral-plane strings and `\n` and `\r\n` sequences (counted as 1 and 2 code points). Tag with `// Feature: ghostboard-shell, Property 3: ...`.
    - Depends on: 2.4, 3.1
    - Files: `tests/properties/post-validator.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.20, 10.2, 10.3_

  - [x] 3.4 Implement post sorting
    - Create `src/features/posts/post-sort.ts` with `sortPosts(posts: readonly Post[]): Post[]`: non-mutating; compares `Date.parse(clientCreatedAt)` epoch milliseconds descending (never a string comparison of the timestamp), ties broken by `mutationId` ascending using UTF-16 code-unit comparison (`a < b`), never `localeCompare`.
    - Depends on: 1.1
    - Files: `src/features/posts/post-sort.ts`
    - Done when: `npm run build` passes and the file contains neither `localeCompare` nor a direct string comparison of `clientCreatedAt`.
    - _Requirements: 3.4, 3.5_

  - [x] 3.5 Write unit tests for post sorting
    - Concrete orderings: newest first, tie broken by `mutationId` code-unit order (including an uppercase versus lowercase case that differs from locale order), two timestamps for the same instant in different formats (`...Z` versus `+00:00`) compare as equal, input array not mutated, empty array. No test asserts the order of two Posts created within one real millisecond.
    - Depends on: 2.3, 3.4
    - Files: `tests/unit/post-sort.test.ts`
    - Done when: the file passes under `npm run test` and fails if the comparison is changed to a string comparison.
    - _Requirements: 3.4, 10.1, 10.17_

  - [x] 3.6 Write property test for sort idempotence and permutation independence
    - **Property 1: Sort idempotence and permutation independence**
    - **Validates: Requirements 3.4, 3.5**
    - Depends on: 2.4, 3.4
    - Files: `tests/properties/post-sort-idempotence.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 3.4, 3.5, 10.3_

  - [x] 3.7 Write property test for sort ordering
    - **Property 2: Sort respects timestamp-then-id ordering**
    - **Validates: Requirements 3.4**
    - Oracle uses parsed epoch milliseconds and UTF-16 code-unit `mutationId` comparison.
    - Depends on: 2.4, 3.4
    - Files: `tests/properties/post-sort-order.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 3.4, 10.3_

  - [x] 3.8 Implement draft store
    - Create `src/features/posts/draft-store.ts` with `Draft`, `DraftMap`, `getDraft`, `setDraft`, `applyCreateResult` as pure functions. `applyCreateResult` clears the board's draft only for an ok result and returns the drafts unchanged for any `RepositoryError`, whether or not the board is the Active_Board. Changing one board's entry never changes another board's entry.
    - Depends on: 1.2
    - Files: `src/features/posts/draft-store.ts`
    - Done when: `npm run build` passes and the module imports no React.
    - _Requirements: 4.15, 4.17, 4.18, 4.19, 7.7_

  - [x] 3.9 Write unit tests for draft store
    - For each `RepositoryErrorKind` the drafts are unchanged; an ok result clears only the submitted board's draft; boards keep independent drafts; `setDraft` for one board leaves other boards' drafts untouched. Run `npm run test` and record the real result.
    - Depends on: 2.3, 3.8
    - Files: `tests/unit/draft-store.test.ts`
    - Done when: the file passes under `npm run test` and fails if `applyCreateResult` clears the draft on an error result.
    - _Requirements: 4.15, 4.18, 4.19, 7.7, 10.1_

  - [x] 3.10 Implement composer status store
    - Create `src/features/posts/composer-status.ts` with `ComposerStatus` (`submitting`, `fieldErrors`, `submitError?`), `ComposerStatusMap`, `getComposerStatus`, `setComposerStatus`, `applySubmitResult` as pure functions keyed by `boardId`. `applySubmitResult`: ok result gives `submitting: false`, empty `fieldErrors`, no `submitError`; `validation` error sets `fieldErrors` from the error and leaves `submitError` unchanged; other error kinds set `submitError` and leave `fieldErrors` unchanged. Only the entry for the target `boardId` changes. Imports `FieldErrors` from `src/lib/post-validator.ts` (feature depends on lib, never the reverse).
    - Depends on: 1.2, 3.1
    - Files: `src/features/posts/composer-status.ts`
    - Done when: `npm run build` passes and the module imports no React.
    - _Requirements: 4.8, 4.9, 4.10, 4.17, 4.19, 7.7_

  - [x] 3.11 Write unit tests for composer status store
    - Ok result clears status for the target board only; `validation` error populates `fieldErrors`; `not-found` and `unavailable` populate `submitError` and keep `fieldErrors`; a status for board A is unchanged by an update to board B. Run `npm run test` and record the real result.
    - Depends on: 2.3, 3.10
    - Files: `tests/unit/composer-status.test.ts`
    - Done when: the file passes under `npm run test` and fails if `applySubmitResult` writes to a board other than the target.
    - _Requirements: 4.10, 4.17, 4.19, 10.1_

  - [x] 3.12 Implement submit gate
    - Create `src/features/posts/submit-gate.ts` with `SubmitGate` (set of in-flight `boardId`s), `tryBegin(gate, boardId)` returning `{ gate, began }` (`began: false` and the gate unchanged when `boardId` is already in flight), and `end(gate, boardId)` (no-op when absent). Pure and React-free.
    - Depends on: none
    - Files: `src/features/posts/submit-gate.ts`
    - Done when: `npm run build` passes and the module imports no React.
    - _Requirements: 4.16_

  - [x] 3.13 Write unit tests for submit gate
    - A second `tryBegin` for a board id already begun reports `began: false` and leaves the gate unchanged until `end`; gates for different board ids are independent; `end` on an absent board id is a no-op. Run `npm run test` and record the real result.
    - Depends on: 2.3, 3.12
    - Files: `tests/unit/submit-gate.test.ts`
    - Done when: the file passes under `npm run test` and fails if `tryBegin` always returns `began: true`.
    - _Requirements: 4.16, 10.1, 10.13_

  - [x] 3.14 Write property test for submit gate
    - **Property 12: The submit gate admits at most one in-flight submission per board**
    - **Validates: Requirements 4.16**
    - Generate random interleavings of `tryBegin`/`end` across several board ids.
    - Depends on: 2.3, 3.12
    - Files: `tests/properties/submit-gate.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 4.16, 10.3, 10.13_

  - [x] 3.15 Write property test for draft and status isolation across boards
    - **Property 13: Composer draft and status updates never cross boards**
    - **Validates: Requirements 4.17, 4.18, 4.19**
    - Generate random `DraftMap`, `ComposerStatusMap`, board ids, and result values (ok and each error kind); assert only the target board's entry changes for `setDraft`, `applyCreateResult`, `setComposerStatus`, `applySubmitResult`.
    - Depends on: 2.4, 3.8, 3.10
    - Files: `tests/properties/composer-isolation.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 4.17, 4.18, 4.19, 10.3, 10.13_

- [x] 4. Seed data and Mock_Repository
  - [x] 4.1 Create seed data
    - Create `src/db/repositories/seed-data.ts`: five boards with these fixed ids and slugs, in this order: Announcements `00000000-0000-4000-8000-000000000001` (`announcements`), Campus `00000000-0000-4000-8000-000000000002` (`campus`), Events `00000000-0000-4000-8000-000000000003` (`events`), General `00000000-0000-4000-8000-000000000004` (`general`), Help `00000000-0000-4000-8000-000000000005` (`help`), each with a non-empty description; 15-25 fictional posts (`origin: 'mock-seed'`, `syncStatus: null`, every `clientCreatedAt` a Canonical_Timestamp); `help` has zero posts (the empty board must be one of Campus, Events, General, or Help, never Announcements); `announcements` has at least one post; at least one post with tags and one without. No real personal data. Record the five ids and slugs in a header comment so a later migration can reuse them.
    - Depends on: 1.1
    - Files: `src/db/repositories/seed-data.ts`
    - Done when: `npm run build` passes, the file contains 5 boards and 15-25 posts, and the five board ids match the list above exactly.
    - _Requirements: 2.1, 2.2, 2.9, 2.10, 2.11, 2.12, 3.12, 5.10, 6.7_

  - [x] 4.2 Implement filter helper and Mock_Repository
    - Create `src/db/repositories/filter-posts.ts` (`filterPostsByBoard`).
    - Create `src/db/repositories/mock-repository.ts` with `createMockRepository(seedBoards, seedPosts)` returning `PostRepository & MockRepositoryTestHooks`. `MockRepositoryTestHooks` is declared in `mock-repository.ts` (not in `post-repository.ts`) with `failNextCall` and `delayNextCall` as REQUIRED members (neither optional nor `?`-marked), and the returned object always implements both. Neither appears in the production `PostRepository` contract. Per-instance state, deep-copy results, re-validation with `validatePostInput` imported from `src/lib/post-validator.ts`, `not-found` for unknown board on `createPost` and `listPostsByBoard`, `crypto.randomUUID()` `mutationId`, derived fields (`GUEST`, `[]`, `local-demo`, `null`, `new Date().toISOString()`), stores the trimmed values returned by the validator (interior newlines unchanged), and the required one-shot `failNextCall` / `delayNextCall` members of `MockRepositoryTestHooks`.
    - Depends on: 1.2, 3.1, 4.1
    - Files: `src/db/repositories/filter-posts.ts`, `src/db/repositories/mock-repository.ts`
    - Done when: `npm run build` passes, a search shows no import from `src/features/`, `src/components/`, or `src/app/` in `src/db/`, `MockRepositoryTestHooks` declares both `failNextCall` and `delayNextCall` as non-optional members, and neither name appears in `src/db/repositories/post-repository.ts`.
    - _Requirements: 2.4, 3.12, 4.11, 4.12, 4.13, 6.1, 6.2, 6.3, 6.6, 6.8, 6.9, 6.10, 9.9_

  - [x] 4.3 Write unit tests for Mock_Repository and seed data
    - Seed: 5 boards, order, slugs, and ids. Assert the ids equal exactly, by slug, `announcements` `00000000-0000-4000-8000-000000000001`, `campus` `...0002`, `events` `...0003`, `general` `...0004`, `help` `...0005` (full prefix `00000000-0000-4000-8000-00000000000N`), that each id matches the version-4 UUID shape `^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`, and that slugs are unique (Req 2.11, 2.12). Also: post count 15-25, tagged and untagged posts, every seed `clientCreatedAt` satisfies `new Date(value).toISOString() === value` (Canonical_Timestamp, Req 3.12).
    - Seed emptiness: assert Announcements has at least one seeded Post (2.10) and assert at least one board other than Announcements has zero seeded Posts (2.9).
    - Behavior: valid create with derived fields and a Canonical_Timestamp, unknown board `not-found` for create and list, invalid input `validation` without altering stored posts, `failNextCall` and `delayNextCall` (required members, called without optional chaining) per operation and error kind, a type-level check that `PostRepository` has neither member, returned copies, stable `mutationId`, board filtering.
    - Depends on: 2.3, 4.2
    - Files: `tests/unit/mock-repository.test.ts`, `tests/unit/seed-data.test.ts`
    - Done when: both files pass under `npm run test` and fail if a seed timestamp is changed to a non-canonical format or a board id or slug differs from the fixed list.
    - _Requirements: 2.1, 2.2, 2.4, 2.9, 2.10, 2.11, 2.12, 3.12, 4.11, 4.12, 4.13, 6.6, 6.8, 6.9, 6.10, 10.1_

  - [x] 4.4 Write property test for creation round trip
    - **Property 5: Post creation round-trips through the repository**
    - **Validates: Requirements 6.11**
    - Fresh repository per run. Uses the real repository and validator. Expected `title` and `content` are the trimmed input values.
    - Depends on: 2.4, 4.2
    - Files: `tests/properties/mock-repository-roundtrip.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 6.11, 10.3_

  - [x] 4.5 Write property test for unique ids and derived fields
    - **Property 6: Created posts have a fresh unique id and correct derived fields**
    - **Validates: Requirements 4.11, 4.12**
    - Depends on: 2.4, 4.2
    - Files: `tests/properties/mock-repository-created-fields.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 4.11, 4.12, 10.3_

  - [x] 4.6 Write property test for invalid input rejection
    - **Property 4: Invalid input never reaches the repository's stored data**
    - **Validates: Requirements 4.13**
    - Depends on: 2.4, 4.2
    - Files: `tests/properties/mock-repository-invalid-input.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 4.13, 10.3_

  - [x] 4.7 Write property test for unknown board ids
    - **Property 7: Unknown board id is rejected without side effects**
    - **Validates: Requirements 6.6**
    - Depends on: 2.4, 4.2
    - Files: `tests/properties/mock-repository-unknown-board.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 6.6, 10.3_

  - [x] 4.8 Write property test for defensive copies
    - **Property 8: Repository results are defensive copies**
    - **Validates: Requirements 6.10**
    - Depends on: 2.4, 4.2
    - Files: `tests/properties/mock-repository-copies.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 6.10, 10.3_

  - [x] 4.9 Write property test for board filtering
    - **Property 9: Board filter returns exactly that board's posts**
    - **Validates: Requirements 2.4**
    - This is the Vitest side of the board-filtering split (Req 10.1, no UI). UI board selection is covered separately by Playwright in 9.2 (Req 10.19).
    - Depends on: 2.4, 4.2
    - Files: `tests/properties/filter-posts.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 2.4, 10.1, 10.3_

- [x] 5. Connectivity monitor
  - [x] 5.1 Implement connectivity watcher and hook
    - Create `src/features/sync/connectivity-watcher.ts` exporting `reduceConnectivityEvent` and `createConnectivityWatcher(windowLike)` (initial state from `onLine`, adds `online`/`offline` listeners, returns an unsubscribe that removes both).
    - Create `src/features/sync/use-connectivity.ts` exporting `useConnectivity()` as a thin React wrapper over the watcher; its effect cleanup calls the unsubscribe.
    - Depends on: 1.1
    - Files: `src/features/sync/connectivity-watcher.ts`, `src/features/sync/use-connectivity.ts`
    - Done when: `npm run build` passes and the watcher module imports no React.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 9.1_

  - [x] 5.2 Write unit tests for connectivity logic
    - Reducer maps `online`/`offline`; watcher initial state from `onLine` true and false; unsubscribe removes both listeners (hand-rolled fake window, no DOM). Named `connectivity-state.test.ts` per the design.
    - Depends on: 2.3, 5.1
    - Files: `tests/unit/connectivity-state.test.ts`
    - Done when: the file passes under `npm run test` and fails if unsubscribe stops removing one listener.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 10.1_

  - [x] 5.3 Write property test for connectivity tracking
    - **Property 11: Connectivity state tracks the latest browser event**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4**
    - Depends on: 2.3, 5.1
    - Files: `tests/properties/connectivity-watcher.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 10.3_

- [x] 6. Request-token guard and StrictMode-safe loading
  - [x] 6.1 Implement latest-request guard
    - Create `src/features/posts/latest-request-guard.ts`: a pure helper `createLatestRequestGuard()` that issues a monotonically increasing token per request (`issue()`) and answers `isCurrent(token)` as true only for the most recently issued token. A comparison of `boardId` is not used anywhere. Used by `useBoardPosts` for board switches and Retry.
    - Depends on: none
    - Files: `src/features/posts/latest-request-guard.ts`
    - Done when: `npm run build` passes and the module imports no React and no board id.
    - _Requirements: 7.5_

  - [x] 6.2 Write property test for stale responses
    - **Property 10: Only the latest issued post-list request is ever applied**
    - **Validates: Requirements 7.5**
    - Drive deferred promises with controlled resolution order against the real guard; no timers. The generator includes sequences shaped like A → B → A and two Retries on the same board id, and every resolution-order permutation. The oracle applies only the response of the last issued request.
    - Depends on: 2.3, 6.1
    - Files: `tests/properties/latest-request-guard.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs, and the test fails if the guard is replaced by a `boardId` equality check.
    - _Requirements: 7.5, 10.3, 10.13_

  - [x] 6.3 Implement cancellable-load helper
    - Create `src/lib/cancellable-load.ts` exporting a pure helper (for example `startCancellableLoad(load, apply)`) that declares its own local `cancelled` flag per invocation, checks it before calling `apply` on success or error, and returns a cleanup function that sets the flag. No shared mounted ref, no React import. Used by `useBoards` and `useBoardPosts` inside `useEffect`, so each effect invocation owns its flag.
    - Depends on: none
    - Files: `src/lib/cancellable-load.ts`
    - Done when: `npm run build` passes and the module imports nothing from `src/features/`, `src/components/`, or `src/app/`.
    - _Requirements: 7.8, 9.9_

  - [x] 6.4 Write unit tests for StrictMode-shaped effect invocation
    - Simulate two overlapping invocations (the first cleaned up before the second resolves) for both resolution orders: `apply` is called exactly once, with the second invocation's result, and never with the first's. Also test that a cleanup before resolution prevents `apply` for error results.
    - Depends on: 2.3, 6.3
    - Files: `tests/unit/strict-mode-effects.test.ts`
    - Done when: the file passes under `npm run test` and fails if the `cancelled` flag is replaced by a shared never-reset flag.
    - _Requirements: 7.8, 10.1, 10.14_

  - [x] 6.5 Write property test for StrictMode double invocation
    - **Property 14: StrictMode double-invocation produces exactly one applied result**
    - **Validates: Requirements 7.8**
    - Generate both resolution orderings and arbitrary success or error results for the two invocations.
    - Depends on: 2.3, 6.3
    - Files: `tests/properties/strict-mode-effects.property.test.ts`
    - Done when: `npm run test:properties` passes this file with at least 100 runs.
    - _Requirements: 7.8, 10.3, 10.14_

- [x] 7. Design system, UI components, and composition
  - [x] 7.1 Replace starter styles with Design_Tokens
    - Rewrite `src/index.css`: CSS custom properties (background, surface, text, green phosphor accent, amber warning, error, border, focus ring, spacing, system monospace font stack), dark theme, visible `:focus-visible` ring, 4.5:1 text and 3:1 boundary contrast, CSS-only low-opacity scanline overlay with `pointer-events: none`, `prefers-reduced-motion: reduce` disabling animations, transitions, and scanline motion. Define token colors as plain hex values so the contrast test in 7.20 can read them. No external fonts, images, scripts, or stylesheets.
    - Depends on: none
    - Files: `src/index.css`
    - Done when: `npm run build` passes and `src/index.css` contains no `@import`, `url(http`, or light-theme starter values.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.10_

  - [x] 7.2 Create shared status components
    - Create `src/components/StatusMessage.tsx` (loading, empty, error variants; the error variant carries `role="alert"`, an optional Retry button with accessible name; loading and empty variants carry no live role, because they are announced through the polite live region, see 7.18) and `src/components/LiveRegion.tsx` (visually hidden `aria-live="polite"` element that always exists in the DOM).
    - Depends on: 1.2, 7.1
    - Files: `src/components/StatusMessage.tsx`, `src/components/LiveRegion.tsx`
    - Done when: `npm run lint` and `npm run build` pass, the error variant renders `role="alert"` exactly once, and the files contain no `JSX.Element`.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.6, 8.9, 9.1, 9.15_

  - [x] 7.3 Create SyncBadge
    - Create `src/features/sync/SyncBadge.tsx`: lookup table of four statuses to `{ label, Icon }` (PENDING, SYNCING, SYNCED, FAILED with distinct lucide icons), icons `aria-hidden`, text always visible. Do not annotate the return type with `JSX.Element`; use `ReactElement` imported with `import type` from `react`.
    - Depends on: 1.1, 7.1
    - Files: `src/features/sync/SyncBadge.tsx`
    - Done when: `npm run lint` and `npm run build` pass and the file contains no `JSX.Element`.
    - _Requirements: 3.9, 5.11, 5.12, 8.9, 9.15_

  - [x] 7.4 Write component tests for SyncBadge
    - Using `renderToStaticMarkup`, assert for each of `pending`, `syncing`, `synced`, `failed` the visible label text, that the four icons are distinct, and that every icon carries `aria-hidden`. Run `npm run test` and record the real result.
    - Depends on: 2.3, 7.3
    - Files: `tests/unit/sync-badge.test.tsx`
    - Done when: the file passes under `npm run test` and fails if a label is removed or an icon loses `aria-hidden`.
    - _Requirements: 5.11, 5.12, 8.9, 10.11_

  - [x] 7.5 Write component tests for StatusMessage and LiveRegion
    - Using `renderToStaticMarkup`, assert loading text, empty text, error text with `role="alert"` and a Retry button with an accessible name, no live role on loading and empty variants, and that `LiveRegion` renders `aria-live="polite"`. Run `npm run test` and record the real result.
    - Depends on: 2.3, 7.2
    - Files: `tests/unit/status-message.test.tsx`
    - Done when: the file passes under `npm run test` and fails if the error variant loses `role="alert"`.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.6, 10.11_

  - [x] 7.6 Create StatusBar
    - Create `src/features/sync/StatusBar.tsx` (props `connectivity`, `dataMode`): ONLINE/OFFLINE with icon described as browser network state, LOCAL DEMO MODE with icon, and a statement that posts are in memory on this device and lost on reload. Render no disabled or placeholder control for retry sync, AI Digest, Ghost Mode, or any other future synchronization feature (Req 5.13). `SyncBadge` (7.3) stays as the only reserved sync-state display. No last-sync time, pending count, or success message. Rendered in a `footer` landmark. Return type is `ReactElement` (`import type`), never `JSX.Element`.
    - Depends on: 5.1, 7.1, 7.3
    - Files: `src/features/sync/StatusBar.tsx`
    - Done when: `npm run lint` and `npm run build` pass, the markup contains no `button`, `disabled` attribute, or text naming AI Digest, Ghost Mode, or retry sync, and no text implies server reachability (asserted by 7.22).
    - _Requirements: 1.5, 5.5, 5.6, 5.7, 5.8, 5.9, 5.13, 5.14, 9.15_

  - [x] 7.7 Create repository injection point
    - Create `src/app/repository-context.tsx` (`RepositoryContext`, `useRepository()`) and `src/app/AppProviders.tsx` that creates the repository exactly once through the lazy initializer `useState(() => createMockRepository(seedBoards, seedPosts))[0]` (no module-level factory call) and provides it. This is the only place importing the Mock_Repository, and the only place features reach the repository from: feature hooks receive it as a parameter.
    - Depends on: 1.2, 4.2
    - Files: `src/app/repository-context.tsx`, `src/app/AppProviders.tsx`
    - Done when: `npm run lint` and `npm run build` pass, `createMockRepository` is imported only in `src/app/`, the repository is created only through the `useState` lazy initializer, and the files contain no `JSX.Element`.
    - _Requirements: 6.5, 7.8, 9.1, 9.8, 9.15_

  - [x] 7.8 Add test seam for failure and delay injection
    - Create `src/app/test-hooks.ts` exporting a pure `installTestHooks({ target, repository, isTestBuild, search })` that returns a cleanup function. Its `repository` parameter is typed `MockRepositoryTestHooks` (imported with `import type` from `src/db/repositories/mock-repository.ts`), whose `failNextCall` and `delayNextCall` are required members, so no optional chaining or existence check is needed and the production `PostRepository` type is never widened. It installs `failNextCall` and `delayNextCall` of the repository on `target.__ghostboardTestHooks` only when BOTH `isTestBuild` is true (`import.meta.env.VITE_GHOSTBOARD_TEST_HOOKS === 'true'`) AND `new URLSearchParams(search).get('testHooks') === '1'`; otherwise it installs nothing and returns a no-op cleanup. The cleanup deletes the property. Declare the `window.__ghostboardTestHooks` global type in this file. Add a comment that the hooks expose only in-memory mock behavior and the build flag is public and holds no secret.
    - In `AppProviders.tsx`, call `installTestHooks` inside a `useEffect` that depends on the single repository instance and returns its cleanup. Never call it during render or inside the `useState` lazy initializer. Under StrictMode's mount, cleanup, remount cycle the effect installs, removes, and reinstalls, leaving exactly one interface bound to the one repository instance (Req 6.15, 6.16). In a Normal_Build the property never exists, even with `?testHooks=1` (Req 6.13).
    - Depends on: 7.7
    - Files: `src/app/AppProviders.tsx`, `src/app/test-hooks.ts`
    - Done when: `npm run lint` and `npm run build` pass, `installTestHooks` is called only inside a `useEffect` with a returned cleanup, and unit tests 7.21 and e2e tests 9.12, 9.13, and 9.14 cover the behavior.
    - _Requirements: 6.8, 6.9, 6.12, 6.13, 6.14, 6.15, 6.16, 10.13, 10.20, 10.21_

  - [x] 7.9 Implement boards hook
    - Create `src/features/boards/use-boards.ts` (`useBoards(repository)`): load state, error, retry; loads inside an effect through `startCancellableLoad` from `src/lib/cancellable-load.ts` so each effect invocation owns its `cancelled` flag.
    - Depends on: 1.2, 6.3
    - Files: `src/features/boards/use-boards.ts`
    - Done when: `npm run lint` (including the React hooks rules) and `npm run build` pass, and the file does not import from `src/app/`.
    - _Requirements: 2.2, 2.3, 7.1, 7.3, 7.8, 9.8_

  - [x] 7.10 Implement BoardNavigator
    - Create `src/features/boards/BoardNavigator.tsx` (props per design): list in repository order, `aria-current` plus visible text or icon marker, loading and error with Retry through `StatusMessage`, keyboard operable, `button` elements.
    - Depends on: 1.2, 7.2
    - Files: `src/features/boards/BoardNavigator.tsx`
    - Done when: `npm run lint` and `npm run build` pass and the file contains no `JSX.Element` (return type `ReactElement` via `import type`).
    - _Requirements: 2.2, 2.5, 2.8, 7.1, 7.3, 9.15_

  - [x] 7.11 Implement board posts hook
    - Create `src/features/posts/use-board-posts.ts` (`useBoardPosts(repository, boardId)`): every load (board change or Retry) takes a token from `createLatestRequestGuard()` and applies its result only when `isCurrent(token)` (the token is the sole check, never a `boardId` comparison), and loads inside an effect through `startCancellableLoad`. Exposes `posts`, `loadState`, `error`, `retry`, and `addPost(boardId, post)`, which merges only when `boardId` equals the board the hook currently shows.
    - Depends on: 1.2, 6.1, 6.3
    - Files: `src/features/posts/use-board-posts.ts`
    - Done when: `npm run lint` and `npm run build` pass and the file does not import from `src/app/`.
    - _Requirements: 4.18, 7.2, 7.4, 7.5, 7.8_

  - [x] 7.12 Implement PostFeed
    - Create `src/features/posts/PostFeed.tsx`: sorted via `sortPosts`, `mutationId` keys, plain-text rendering with no `dangerouslySetInnerHTML`, `time` element with `datetime`, tags only when present (tag key includes the index), `SyncBadge` when `syncStatus` is non-null else LOCAL DEMO label, sample-data versus created-locally label from `origin`, empty state naming the board, loading and error with Retry through `StatusMessage`, wrapping of long strings, and line breaks in content preserved. Render each content element with the class `post-content` and define, in a new co-located stylesheet `src/features/posts/post-feed.css` imported by `PostFeed.tsx`, `white-space: pre-wrap` and `overflow-wrap: anywhere` for that class (Req 3.11, 3.13). Return type is `ReactElement` (`import type`), never `JSX.Element`.
    - Depends on: 3.4, 7.2, 7.3
    - Files: `src/features/posts/PostFeed.tsx`, `src/features/posts/post-feed.css`
    - Done when: `npm run lint` and `npm run build` pass, the TSX file contains no `dangerouslySetInnerHTML` or `JSX.Element`, and `post-feed.css` sets `white-space: pre-wrap` on `.post-content`.
    - _Requirements: 2.6, 3.1, 3.2, 3.3, 3.4, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.13, 5.10, 7.2, 7.4, 9.15_

  - [x] 7.13 Implement PostComposer
    - Create `src/features/posts/PostComposer.tsx`: labeled title input and content textarea (no native `maxlength` attribute on either field, because it counts UTF-16 units and would conflict with code-point validation, and over-limit errors must stay reachable, Req 4.21), submit button naming the Active_Board, client validation through `validatePostInput` from `src/lib/post-validator.ts`, per-field errors linked with `aria-describedby`, focus moved to the first invalid field on failed validation, a visible counter per field showing the current Character_Count from `countCharacters` in `src/lib/post-validator.ts` and the limit (for example `3 / 100`, Req 4.14, 4.22; the validator stays the authoritative check, and newlines in `content` pass through unchanged, Req 4.20), submitting indicator with text and disabled button, non-field "Post was not created" error that keeps entered values, no repository call when invalid, remains enabled while offline. Props follow the design (`activeBoard`, `draft`, `onDraftChange`, `onSubmit(ValidPostInput)`, `status: ComposerStatus`) plus an `onInvalid(errors)` callback so that client-side field errors can be stored per board by `AppShell`.
    - Depends on: 3.1, 3.10, 7.2
    - Files: `src/features/posts/PostComposer.tsx`
    - Done when: `npm run lint` and `npm run build` pass, the file does not import `MockRepository` or call any repository method, contains no `maxlength` and no `JSX.Element`, and renders a counter for each field.
    - _Requirements: 4.1, 4.6, 4.7, 4.9, 4.10, 4.14, 4.20, 4.21, 4.22, 5.14, 9.8, 9.15_

  - [x] 7.14 Write component state tests for BoardNavigator and PostFeed
    - Using `renderToStaticMarkup`, assert: BoardNavigator loading text, error text with `role="alert"` and Retry button, order of five boards, `aria-current` plus visible marker on the active board; PostFeed loading text, error text with Retry, empty state naming the board, tags shown and omitted, LOCAL DEMO label with no SyncBadge for `syncStatus: null`, SyncBadge for a non-null status, sample-data versus created-locally labels, `time` element with `datetime`, and that content such as `<img src=x onerror=alert(1)>` appears escaped as text. Also assert that content containing `\n` renders inside an element with the class `post-content`, and read `src/features/posts/post-feed.css` with `node:fs` to assert it sets `white-space: pre-wrap` and `overflow-wrap: anywhere` for that class (Req 3.13, 3.11). Run `npm run test` and record the real result.
    - Depends on: 2.3, 7.10, 7.12
    - Files: `tests/unit/board-navigator.test.tsx`, `tests/unit/post-feed.test.tsx`
    - Done when: both files pass under `npm run test` and fail if `PostFeed` renders content as HTML or the `pre-wrap` rule is removed.
    - _Requirements: 2.5, 2.6, 3.2, 3.3, 3.7, 3.8, 3.9, 3.10, 3.11, 3.13, 5.10, 7.1, 7.2, 7.3, 7.4, 10.11_

  - [x] 7.15 Write component state tests for PostComposer
    - Using `renderToStaticMarkup`, assert: labeled fields, submit button naming the board, field error text linked by `aria-describedby` to the matching field, submitting indicator text with a disabled submit button, non-field "Post was not created" error with entered values still present, counters showing the code-point count and the limit (a draft of three emoji shows 3 and 100, not 6), no `maxlength` attribute on the title input or the textarea. Run `npm run test` and record the real result.
    - Depends on: 2.3, 7.13
    - Files: `tests/unit/post-composer.test.tsx`
    - Done when: the file passes under `npm run test` and fails if `aria-describedby` is removed from a field or a `maxlength` attribute is added.
    - _Requirements: 4.1, 4.6, 4.9, 4.10, 4.14, 4.21, 4.22, 10.11_

  - [x] 7.16 Compose AppShell layout and replace the Vite starter
    - Create `src/app/AppShell.tsx`: Header with the GhostBoard name and the active board name; `nav`, `main`, `footer` landmarks; calls `useRepository()`, then `useBoards(repository)` and `useBoardPosts(repository, activeBoardId)`; selects the Active_Board with slug `announcements` once boards load; renders `BoardNavigator`, `PostFeed`, and `StatusBar` (using `useConnectivity()`); persistent sidebar at >= 768px (breakpoint constant 768).
    - Rewrite `src/App.tsx` to compose `<AppProviders><AppShell /></AppProviders>` only. Rewrite `src/App.css` for the layout (no horizontal overflow from 320 to 1920px, long-string wrapping). Ensure `src/main.tsx` still imports `index.css`. Remove all Vite starter markup and imports; leave unused starter assets in place unless nothing references them and the user approves deleting them.
    - The composer and mobile toggle are added in 7.17 and 7.19. Do not add them here.
    - Depends on: 5.1, 7.6, 7.7, 7.9, 7.10, 7.11, 7.12
    - Files: `src/app/AppShell.tsx`, `src/App.tsx`, `src/App.css`
    - Done when: `npm run lint` and `npm run build` pass, `src/App.tsx` contains only the composition, the files contain no `JSX.Element`, and the default board feed renders when the built app is opened (covered by e2e 9.1).
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6, 2.2, 2.3, 2.4, 9.3, 9.8, 9.15_

  - [x] 7.17 Add mobile navigator toggle behavior
    - In `AppShell.tsx` and `App.css`: below 768px render the navigator as a panel controlled by a toggle button with `aria-expanded` and `aria-controls` referencing the panel id. Escape (listener attached only while the panel is open and removed on close or unmount) and activating a Board both call one close handler that closes the panel and calls `.focus()` on the toggle button ref. The Post_Feed stays reachable.
    - Depends on: 7.16
    - Files: `src/app/AppShell.tsx`, `src/App.css`
    - Done when: `npm run lint` and `npm run build` pass and exactly one close handler exists, called from both input paths (covered by e2e 9.3).
    - _Requirements: 1.3, 1.7, 1.8, 1.9, 2.7_

  - [x] 7.18 Wire polite live-region announcements
    - In `AppShell.tsx`: render `LiveRegion` once and write a single current message to it for boards or posts finished loading, the empty state shown, and a Post added to a named board. Errors use only the `role="alert"` `StatusMessage` and are never also written to the live region, so each message uses exactly one mechanism.
    - Depends on: 7.2, 7.17
    - Files: `src/app/AppShell.tsx`
    - Done when: `npm run lint` and `npm run build` pass and no message string is passed to both `LiveRegion` and an alert `StatusMessage`.
    - _Requirements: 4.8, 7.6_

  - [x] 7.19 Integrate composer, drafts, status, and submit gate
    - In `AppShell.tsx`: hold the draft map (changed only through `draft-store.ts`), the `ComposerStatusMap` (only through `composer-status.ts`), and the `SubmitGate` (only through `submit-gate.ts`). Render `PostComposer` for the Active_Board with that board's draft and status. Submit handler for board X: `tryBegin(gate, X)`; if `began` is false, return without calling the repository; otherwise set X's submitting status and call `repository.createPost({ boardId: X, ... })` with the trimmed values and X captured at submission time; on settle always call `end(gate, X)` and update X's status through `applySubmitResult` and X's draft through `applyCreateResult`; on success call `addPost(X, post)` and announce "Post added to X" (Post is merged only when X is still the Active_Board, otherwise the feed is untouched and the Post appears when X is later selected); on error keep X's draft and store the error under X so it displays when X is later active. `onInvalid` writes field errors to X's status entry through `setComposerStatus`. Board and Post list failures never write the draft map, status map, or gate. While no Active_Board exists (Boards loading, or `listBoards` failed), render no `PostComposer` and create no draft or status entry for any Board (Req 7.9). The composer appears only after Boards load and an Active_Board is selected, and after a successful Retry it starts with an empty draft.
    - Depends on: 3.8, 3.10, 3.12, 7.13, 7.18
    - Files: `src/app/AppShell.tsx`
    - Done when: `npm run lint` and `npm run build` pass, `AppShell.tsx` is the only caller of `createPost`, no component or feature hook calls it, and `PostComposer` is rendered only in a branch guarded by a non-null Active_Board (behavior verified by e2e 9.9).
    - _Requirements: 4.7, 4.8, 4.10, 4.15, 4.16, 4.17, 4.18, 4.19, 7.7, 7.9, 9.8_

  - [x] 7.20 Write design-token contrast test and record ratios
    - Create a Node unit test that reads `src/index.css` (`node:fs`), extracts the hex custom properties, computes WCAG contrast with the relative-luminance formula, and asserts: body text on background and on surface >= 4.5:1, accent and warning and error text on background >= 4.5:1, focus ring on background >= 3:1, border on background >= 3:1. Record each computed ratio in the task report; state NOT VERIFIED for any named pair not computed.
    - Depends on: 2.3, 7.1
    - Files: `tests/unit/design-token-contrast.test.ts`
    - Done when: the file passes under `npm run test`, the report lists every ratio, and the test fails if a token is changed to a low-contrast value.
    - _Requirements: 8.3, 8.6, 10.16_

  - [x] 7.21 Write unit tests for test-hooks installation
    - Test the pure `installTestHooks` from 7.8 under Node with a fake window-shaped target and a real `createMockRepository` instance (both hooks are required members, so no stub omits them). Cases: installs only when the build flag is true AND the search string has `testHooks=1`; installs nothing when the flag is false and the search has `testHooks=1` (Normal_Build); installs nothing when the flag is true and the search lacks `testHooks=1`; the returned cleanup removes the property; install, cleanup, install again (the StrictMode cycle) leaves exactly one interface, bound to the same repository (calling `failNextCall` through it makes that repository's next call fail).
    - Run `npm run test` and record the real result.
    - Depends on: 2.3, 7.8
    - Files: `tests/unit/test-hooks.test.ts`
    - Done when: the file passes under `npm run test` and fails if the `testHooks=1` check, the build-flag check, or the cleanup is removed.
    - _Requirements: 6.12, 6.13, 6.14, 6.15, 6.16, 10.1_

  - [x] 7.22 Write component tests for StatusBar
    - Using `renderToStaticMarkup`, assert: ONLINE and OFFLINE text each with an `aria-hidden` icon, wording that describes the browser network state, LOCAL DEMO MODE text, the statement that posts are in memory on this device and lost on reload, and the absence of any `button` or `disabled` attribute, any text naming AI Digest, Ghost Mode, or retry sync, a last-sync time, a pending count, and any wording that implies a server is reachable or sync succeeded. Run `npm run test` and record the real result.
    - Depends on: 2.3, 7.6
    - Files: `tests/unit/status-bar.test.tsx`
    - Done when: the file passes under `npm run test` and fails if a disabled placeholder control is added to `StatusBar`.
    - _Requirements: 5.5, 5.6, 5.7, 5.8, 5.9, 5.13, 10.11_

- [x] 8. Checkpoint - Core logic and UI compile and pass
  - Depends on: all tasks 1.1 through 7.22
  - Files: none (results reported in the task output)
  - Run `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test`, `npm run test:properties`, and `npx tsc -p tsconfig.app.json --noEmit --strict`. Record each command with its real result. Run lint at this point to see how the installed React hooks rules apply to the hooks. Fix defects instead of editing tests. Ensure all tests pass, ask the user if questions arise.
  - Done when: every command above is recorded with its actual outcome and all non-strict commands exit 0.
  - _Requirements: 9.4, 9.6, 9.10, 9.11_

- [x] 9. Playwright end-to-end tests
  - [x] 9.1 Write e2e test for startup
    - App loads, Header, nav, main, and Status_Bar landmarks present, Announcements active with `aria-current`, five boards in fixed order, ONLINE and LOCAL DEMO MODE text visible, in-memory/lost-on-reload statement visible. Runs in the `normal-build` project. Assert no control named AI Digest, Ghost Mode, or retry sync exists (Req 5.13). Test-hook exposure is covered by 9.13 and 9.14, not here.
    - Default feed: assert the Announcements feed shows at least one Post and not the empty state (2.10). Select a board seeded with zero Posts (for example Help) and assert the empty state naming that board is shown (2.6, 2.9).
    - Must not assert persistence across reload, offline persistence, or sync.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/startup.spec.ts`
    - Done when: the file passes under `npm run test:e2e` or is recorded NOT VERIFIED with the reason.
    - _Requirements: 1.1, 1.5, 2.2, 2.3, 2.6, 2.9, 2.10, 5.5, 5.6, 5.8, 5.13, 10.4, 10.6_

  - [x] 9.2 Write e2e test for board navigation
    - Selecting a board updates the feed and `aria-current`, the empty Help board shows the empty state, keyboard activation works, and on a 375px viewport selecting a board closes the navigator panel and moves focus to the toggle button. This is the Playwright UI-selection test of Req 10.19; board filtering logic is covered separately by the Vitest tests in 4.3 and 4.9 (Req 10.1).
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/board-navigation.spec.ts`
    - Done when: the file passes under `npm run test:e2e` or is recorded NOT VERIFIED with the reason.
    - _Requirements: 1.9, 2.4, 2.5, 2.6, 2.7, 2.8, 10.4, 10.19_

  - [x] 9.3 Write e2e test for mobile navigator keyboard behavior
    - At 375px: the toggle has `aria-expanded="false"` and `aria-controls` referencing the panel; activating it sets `aria-expanded="true"`; pressing Escape closes the panel, sets `aria-expanded="false"`, and returns focus to the toggle. At 1280px no toggle is required and the navigator is a persistent sidebar.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/mobile-navigation.spec.ts`
    - Done when: the file passes under `npm run test:e2e` or is recorded NOT VERIFIED with the reason.
    - _Requirements: 1.2, 1.3, 1.7, 1.8, 10.4_

  - [x] 9.4 Write e2e test for post creation and form validation
    - Valid post appears in the feed without reload, fields clear, LOCAL DEMO and GUEST labels shown, a polite status announcement names the board. Empty and whitespace-only fields show linked field errors, focus moves to the first invalid field, and no post is added. Over-limit title shows the limit message. Unsubmitted draft survives a board switch. Assert the title input and content textarea have no `maxlength` attribute and each visible counter shows the code-point count and limit (for example a title of three emoji shows 3 and 100). Create a Post whose content contains a newline and assert the rendered `.post-content` element has computed `white-space: pre-wrap` and displays two lines. Do not assert the order of two Posts created in the same millisecond.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/post-creation.spec.ts`
    - Done when: the file passes under `npm run test:e2e` or is recorded NOT VERIFIED with the reason.
    - _Requirements: 3.13, 4.1, 4.4, 4.5, 4.6, 4.8, 4.14, 4.15, 4.20, 4.21, 4.22, 10.4, 10.17_

  - [x] 9.5 Write e2e test for the browser connectivity indicator
    - Use `context.setOffline(true)` and assert OFFLINE text, the Post_Composer stays enabled, and a Post can be created and shown in memory; use `context.setOffline(false)` and assert ONLINE. Name it "browser connectivity indicator". Must not assert persistence across reload or synchronization.
    - Depends on: 2.2, 8
    - Files: `tests/e2e/connectivity.spec.ts`
    - Done when: the file passes under `npm run test:e2e` or is recorded NOT VERIFIED with the reason.
    - _Requirements: 5.2, 5.3, 5.5, 5.14, 10.6, 10.12_

  - [x] 9.6 Write e2e test for double submit
    - Runs in the `test-build` project (Test_Build). Load with `?testHooks=1`, call `delayNextCall('createPost', ...)`, submit once, then submit again (button click and Enter in the title input) before the first resolves. Assert exactly one Post with that title is added and the feed count increases by one. The repository is not otherwise observable from the browser, so the DOM is the oracle.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/double-submit.test-build.spec.ts`
    - Done when: the file passes under `npm run test:e2e -- --project=test-build`, `npx playwright test --list --project=normal-build` does not list it, or the result is recorded NOT VERIFIED with the reason.
    - _Requirements: 4.9, 4.16, 6.9, 10.13, 10.21_

  - [x] 9.7 Write e2e test for submit after board switch
    - Runs in the `test-build` project (Test_Build). With `?testHooks=1` and delay injection: submit on board A, switch to B before it resolves, then back to A; assert the Post appears for A, B's feed and composer show no leaked post, error, or draft. Second case with `failNextCall('createPost', 'unavailable')`: submit on A, switch to B, assert B's composer shows no error and A's draft is kept; return to A and assert the "Post was not created" error and the draft are shown.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/submit-after-switch.test-build.spec.ts`
    - Done when: the file passes under `npm run test:e2e -- --project=test-build`, `npx playwright test --list --project=normal-build` does not list it, or the result is recorded NOT VERIFIED with the reason.
    - _Requirements: 4.10, 4.17, 4.18, 4.19, 6.8, 6.9, 10.13, 10.21_

  - [x] 9.8 Write e2e test for rapid board switching and repeated Retry
    - Runs in the `test-build` project (Test_Build). With `?testHooks=1`: delay the first `listPostsByBoard` longer than the later ones, switch A → B → A quickly, and assert the final feed matches the latest request. Second case: inject a failure, press Retry twice on one board, and assert only the latest response is applied.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/rapid-switching.test-build.spec.ts`
    - Done when: the file passes under `npm run test:e2e -- --project=test-build`, `npx playwright test --list --project=normal-build` does not list it, or the result is recorded NOT VERIFIED with the reason.
    - _Requirements: 7.4, 7.5, 6.8, 6.9, 10.13, 10.21_

  - [x] 9.9 Write e2e test for loading and list-error states
    - Runs in the `test-build` project (Test_Build). With `?testHooks=1`: delay `listBoards` and `listPostsByBoard` and assert the loading text appears in the Board_Navigator and the Post_Feed. Board-list failure: inject `unavailable` for `listBoards` and assert the error message and Retry button, and that no Post_Composer is on screen (no title input, content textarea, or submit button), because no Active_Board exists (Req 7.9); then Retry recovers, the Announcements board becomes active, and the composer appears with empty fields. Post-list failure: inject `unavailable` for `listPostsByBoard` after typing a draft, assert the error message and Retry button while the composer stays on screen with the entered draft unchanged, then Retry recovers and the draft is still intact (Req 7.7).
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/loading-and-errors.test-build.spec.ts`
    - Done when: the file passes under `npm run test:e2e -- --project=test-build`, `npx playwright test --list --project=normal-build` does not list it, or the result is recorded NOT VERIFIED with the reason. Report Req 7.7 draft retention for a Board-list failure as NOT VERIFIED by e2e, because no composer or draft exists in that state (Req 7.9).
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.7, 7.9, 6.8, 6.9, 10.11, 10.21_

  - [x] 9.10 Write e2e test for viewport layout
    - At 320px, 375px, 1280px, and 1920px, `document.documentElement.scrollWidth <= viewport width`, and no visible element's bounding box extends beyond the viewport width, including after creating a post with a long unbroken string. At 1280px and 1920px the navigator is a persistent sidebar.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/layout.spec.ts`
    - Done when: the file passes under `npm run test:e2e` or is recorded NOT VERIFIED with the reason.
    - _Requirements: 1.2, 1.4, 3.11, 10.4, 10.5_

  - [x] 9.11 Write e2e test for reduced motion and focus indicator
    - With `page.emulateMedia({ reducedMotion: 'reduce' })` assert animations, transitions, and scanline motion are disabled (computed style). Without it, assert the scanline overlay has `pointer-events: none`. Tab to a button, a board button, and the title input and assert a non-zero computed focus outline.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/reduced-motion.spec.ts`
    - Done when: the file passes under `npm run test:e2e` or is recorded NOT VERIFIED with the reason.
    - _Requirements: 8.4, 8.5, 8.6, 10.15_

  - [x] 9.12 Write e2e test for StrictMode behavior on the dev server
    - Runs in the `test-build-dev` Playwright project (Test_Build dev server, where `<StrictMode>` double-invokes effects) and loads the app with `?testHooks=1`. Assert Boards and Posts finish loading (no stuck loading text), the default board's Posts render exactly once with no duplicate `mutationId` keys or repeated post titles in the DOM, and a created Post appears once and remains after a board switch and back. Assert `window.__ghostboardTestHooks` is defined after the mount, cleanup, and remount cycle, then call `failNextCall('listPostsByBoard', 'unavailable')`, switch board, and assert the error appears once. This shows exactly one interface is installed and it is bound to the surviving repository instance (Req 6.15, 6.16).
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/strict-mode.spec.ts`
    - Done when: the file passes under `npm run test:e2e -- --project=test-build-dev`, `npx playwright test --list --project=normal-build` does not list it, or the result is recorded NOT VERIFIED with the reason.
    - _Requirements: 6.15, 6.16, 7.8, 10.14, 10.21_

  - [x] 9.13 Write e2e acceptance test that a Normal_Build does not expose test hooks
    - Runs in the `normal-build` project (default `npm run build` output served by `vite preview`, variable not `true`). Load `/?testHooks=1` and assert `window.__ghostboardTestHooks` is `undefined`, and still `undefined` after switching a board and creating a Post. Load `/` without the query and assert the same.
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/test-hooks-normal-build.spec.ts`
    - Done when: the file passes under `npm run test:e2e -- --project=normal-build`, `npx playwright test --list --project=test-build` does not list it, and it fails when the build-flag check in `installTestHooks` is reverted (spot-checked in 10.3), or the result is recorded NOT VERIFIED with the reason.
    - _Requirements: 6.13, 10.20, 10.21_

  - [x] 9.14 Write e2e test for Test_Build hook exposure
    - Runs in the `test-build` project. Load `/` without `?testHooks=1` and assert `window.__ghostboardTestHooks` is `undefined` (Req 6.14). Load `/?testHooks=1` and assert `failNextCall` and `delayNextCall` are functions (Req 6.12).
    - Depends on: 2.2, 7.8, 8
    - Files: `tests/e2e/test-hooks-exposure.test-build.spec.ts`
    - Done when: the file passes under `npm run test:e2e -- --project=test-build`, it fails when the `testHooks=1` check is reverted (spot-checked in 10.3), or the result is recorded NOT VERIFIED with the reason.
    - _Requirements: 6.12, 6.14, 10.21_

- [x] 10. Verification
  - [x] 10.1 Run the full command set and record real results
    - Run `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test`, `npm run test:properties`, `npm run test:e2e`, and `npm run check`. Quote each command and its actual outcome. If e2e cannot run (browsers missing, port in use), report **NOT VERIFIED** with the reason. Do not skip, weaken, or comment out failing tests.
    - Depends on: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.13, 9.14
    - Files: none (results reported in the task output)
    - Done when: each command is listed with its real outcome and every failure is either fixed or reported.
    - _Requirements: 9.6, 9.11, 10.7, 10.9_

  - [x] 10.2 Verify structure, security, and strict-compile constraints
    - Run `npx tsc -p tsconfig.app.json --noEmit --strict` and report errors in this feature's files (do not edit `tsconfig.app.json`).
    - Search `src/` for: `dangerouslySetInnerHTML`, imports of `dexie`, `@supabase/supabase-js`, `localStorage`, `sessionStorage`, `indexedDB`, `enum `, `any` without justification comments; imports from `src/features/`, `src/components/`, or `src/app/` inside `src/db/` or `src/lib/`; any `src/features/` import from `src/app/`; confirm `src/lib/post-validator.ts` exists and `src/features/posts/post-validator.ts` does not; confirm no `src/hooks/` or other new top-level `src/` directory.
    - Search `index.html`, `public/`, and `src/**/*.css` for `http://`, `https://`, `@import`, and `url(http`. Confirm file names follow `kebab-case.ts` and `PascalCase.tsx`. Confirm no `package.json` dependency changed (diff of `dependencies` and `devDependencies`). Search `src/` for `JSX.Element` (Req 9.15) and confirm `maxlength` does not appear in `src/features/posts/PostComposer.tsx` (Req 4.21). Confirm `.gitignore` has the required entries and no `.kiro`, `docs`, or `package-lock` entry, that `git ls-files` shows no `.env` file other than `.env.example`, and search `src/`, `supabase/`, `tests/`, `playwright.config.ts`, and `package.json` for credential patterns (`service_role`, `SERVICE_ROLE`, `sk-`, `api_key`, `secret`). `VITE_GHOSTBOARD_TEST_HOOKS` is a public build flag, not a secret (Req 9.12-9.14).
    - Depends on: 8
    - Files: none (results reported in the task output)
    - Done when: every search and the strict compile are recorded with real results and any hit is fixed or reported.
    - _Requirements: 3.7, 4.21, 6.4, 8.7, 8.10, 9.2, 9.4, 9.5, 9.7, 9.8, 9.9, 9.12, 9.13, 9.14, 9.15_

  - [x] 10.3 Final acceptance walkthrough
    - Map each of Requirements 1-10 to the passing test or inspected file that covers it, and list every requirement whose test was NOT VERIFIED, as Req 10.18 requires (Requirement 7.7 draft retention for a Board-list failure is expected to be NOT VERIFIED by e2e because no composer or draft exists in that state, Req 7.9; see design). Review every test name and every assertion in `tests/` against Requirement 10.6 (persistence, offline persistence, sync, Service Worker behavior) and Requirement 10.17 (no order assertion for same-millisecond Posts). Rewrite or remove any test that fails the review rather than rewording it to pass, and per Requirement 10.10 record the whole suite as non-compliant with 10.6 (no partial compliance) if even one such test is found. Confirm each test fails when its behavior is reverted by spot-checking at least the validator, sort, repository, submit gate, and request guard tests (temporarily revert, run, restore; leave the tree clean).
    - Depends on: 10.1, 10.2
    - Files: none (results reported in the task output)
    - Done when: the traceability list, the NOT VERIFIED list, and the spot-check results are in the report and the working tree contains no leftover revert.
    - _Requirements: 10.6, 10.7, 10.9, 10.10, 10.17, 10.18_

- [x] 11. Final checkpoint - Ensure all tests pass
  - Depends on: 10.3
  - Files: none
  - Ensure all tests pass, ask the user if questions arise. Report any NOT VERIFIED items explicitly.
  - Done when: the final command results and the NOT VERIFIED list are reported.
  - _Requirements: 9.6, 10.9_

## Notes

- Test sub-tasks are required (not optional) per the approved scope and `testing.md`.
- Every property from the design is its own sub-task: P1 (3.6), P2 (3.7), P3 (3.3), P4 (4.6), P5 (4.4), P6 (4.5), P7 (4.7), P8 (4.8), P9 (4.9), P10 (6.2), P11 (5.3), P12 (3.14), P13 (3.15), P14 (6.5).
- No dependency, jsdom, `@types/node`, or `fake-indexeddb` is added without asking the user first.
- No task commits or pushes. Only task 2.5 edits `.gitignore`, and it never ignores `.kiro/`, `docs/`, or `package-lock.json`. Playwright and Test_Build output (`test-results/`, `playwright-report/`, `dist-test/`) is ignored through task 2.5 and is not committed.
- Test hooks exist only in a Test_Build with `?testHooks=1`. Specs that need them are named `*.test-build.spec.ts` and run in the `test-build` project; the StrictMode spec runs in `test-build-dev`; everything else runs in the default Normal_Build `normal-build` project.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "2.5", "3.12", "6.1", "6.3", "7.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "3.1", "3.4", "4.1", "5.1", "7.3"] },
    { "id": 2, "tasks": ["2.3", "3.8", "3.10", "4.2", "7.2", "7.6", "7.9", "7.11"] },
    { "id": 3, "tasks": ["2.4", "3.2", "3.5", "3.9", "3.11", "3.13", "3.14", "4.3", "5.2", "5.3", "6.2", "6.4", "6.5", "7.4", "7.5", "7.7", "7.10", "7.12", "7.13", "7.20", "7.22"] },
    { "id": 4, "tasks": ["3.3", "3.6", "3.7", "3.15", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9", "7.8", "7.14", "7.15", "7.16"] },
    { "id": 5, "tasks": ["7.17", "7.21"] },
    { "id": 6, "tasks": ["7.18"] },
    { "id": 7, "tasks": ["7.19"] },
    { "id": 8, "tasks": ["8"] },
    { "id": 9, "tasks": ["9.1", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.8", "9.9", "9.10", "9.11", "9.12", "9.13", "9.14", "10.2"] },
    { "id": 10, "tasks": ["10.1"] },
    { "id": 11, "tasks": ["10.3"] },
    { "id": 12, "tasks": ["11"] }
  ]
}
```
