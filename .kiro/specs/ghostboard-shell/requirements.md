# Requirements Document

## Introduction

GhostBoard resurrects the classic Bulletin Board System (BBS) as an offline-first community application. The `ghostboard-shell` feature builds the frontend foundation only: the responsive application shell, domain models, a repository contract with an in-memory mock implementation, the core board and post interactions, and a terminal-inspired design system.

In this feature all data is fictional, lives in memory, and is lost on page reload. The feature does not implement IndexedDB or Dexie persistence, Service Workers, PWA caching, an Outbox, Supabase access, authentication, or AI features. Future synchronization states are reserved in the model and UI but are never driven by real synchronization.

The requirements reflect `docs/ghostboard-kiroween-plan.md`, the steering files in `.kiro/steering/`, and the repository state inspected on drafting. Section "Assumptions, inconsistencies and missing information" lists the conflicts found and the proposed resolutions. Those items need approval before the design phase.

## Glossary

- **GhostBoard_App**: The React single-page application delivered by this feature.
- **App_Shell**: The responsive layout containing the Header, Board_Navigator, Post_Feed, Post_Composer, and Status_Bar.
- **Header**: The region of the App_Shell showing the GhostBoard name and the active board name.
- **Board**: A community topic area with `id`, `slug`, `name`, and `description`.
- **Board_Navigator**: The sidebar (desktop) or collapsible navigation region (mobile) listing Boards.
- **Active_Board**: The Board currently selected in the Board_Navigator.
- **Post**: A message in a Board with `mutationId`, `boardId`, `authorLabel`, `title`, `content`, `tags`, `clientCreatedAt`, `syncStatus`, and `origin`.
- **Post_Feed**: The region of the App_Shell listing the Posts of the Active_Board.
- **Post_Composer**: The form used to create a Post in the Active_Board.
- **Post_Input**: The pair of raw `title` and `content` strings entered in the Post_Composer.
- **Post_Validator**: The Zod-based function that validates Post_Input and returns trimmed values or field-level errors.
- **Post_Repository**: The TypeScript interface exposing Board listing, Post listing by Board, and Post creation.
- **Mock_Repository**: The in-memory implementation of the Post_Repository seeded with fictional data.
- **Repository_Error**: A typed error result returned by a Post_Repository operation that fails.
- **Connectivity_Monitor**: The browser connectivity hook based on `navigator.onLine` and the window `online` and `offline` events.
- **Status_Bar**: The region of the App_Shell showing connectivity state, data mode, and reserved sync state information.
- **Connectivity_State**: One of `online` or `offline`, shown with the labels ONLINE and OFFLINE. It reflects the browser's own report only.
- **Data_Mode**: The kind of data source in use. In this feature the only value is `local-demo`, shown as LOCAL DEMO MODE.
- **Sync_Status**: The union `pending | syncing | synced | failed`, shown with the labels PENDING, SYNCING, SYNCED, and FAILED.
- **Sync_Badge**: The text and icon indicator for one Sync_Status value.
- **Post_Origin**: The union `mock-seed | local-demo` recording where a Post came from.
- **Design_Tokens**: CSS custom properties defining colors, typography, spacing, and effects.
- **Whitespace**: The set of characters removed by `String.prototype.trim()`.
- **Character_Count**: The number of Unicode code points in a string, computed as the length of `Array.from(value)`, after Whitespace has been trimmed from both ends. Each newline character (U+000A) counts as one code point, and a CRLF pair (U+000D U+000A) counts as two.
- **Test_Hooks_Interface**: The test-only object `window.__ghostboardTestHooks` exposing the Mock_Repository `failNextCall` and `delayNextCall` operations.
- **Test_Build**: A development server or production build started with the environment variable `VITE_GHOSTBOARD_TEST_HOOKS` set to `true`. The variable is a public build flag and holds no secret.
- **Normal_Build**: A development server or production build started without `VITE_GHOSTBOARD_TEST_HOOKS` set to `true`. The default `npm run build` output is a Normal_Build.
- **Canonical_Timestamp**: A string produced by `Date.prototype.toISOString()`, which is UTC, has millisecond precision, and ends in `Z`.
- **Mobile_Viewport**: A viewport 375 CSS pixels wide.
- **Desktop_Viewport**: A viewport 1280 CSS pixels wide.

## Requirements

### Requirement 1: Application shell layout

**User Story:** As a community member, I want a clear BBS-style layout, so that I can find boards, read posts, and write posts on any screen.

#### Acceptance Criteria

1. WHEN the GhostBoard_App loads, THE App_Shell SHALL render the Header, Board_Navigator, Post_Feed, Post_Composer, and Status_Bar.
2. WHILE the viewport width is at least 768 CSS pixels, THE App_Shell SHALL display the Board_Navigator as a persistent sidebar beside the Post_Feed.
3. WHILE the viewport width is below 768 CSS pixels, THE App_Shell SHALL display the Board_Navigator as a control that the user can open and close, and THE App_Shell SHALL keep the Post_Feed and Post_Composer reachable.
4. WHILE the viewport width is between 320 and 1920 CSS pixels, THE App_Shell SHALL render without horizontal page scrolling.
5. THE App_Shell SHALL use semantic landmarks for the Header, navigation, main content, and Status_Bar.
6. THE App_Shell SHALL replace the Vite starter content in `src/App.tsx` and `src/App.css` with the GhostBoard layout composed from separate components.
7. WHILE the viewport width is below 768 CSS pixels, THE App_Shell SHALL expose the Board_Navigator control as a button whose `aria-expanded` attribute reflects the open or closed state and whose `aria-controls` attribute references the navigation panel.
8. WHILE the Board_Navigator panel is open on a viewport below 768 CSS pixels, WHEN the user presses the Escape key, THE App_Shell SHALL close the panel and SHALL move keyboard focus to the Board_Navigator control.
9. WHILE the viewport width is below 768 CSS pixels, WHEN the Board_Navigator closes because the user activated a Board, THE App_Shell SHALL move keyboard focus to the Board_Navigator control.

### Requirement 2: Board navigation

**User Story:** As a community member, I want to pick a board, so that I can read the posts that belong to it.

#### Acceptance Criteria

1. THE Mock_Repository SHALL provide five Boards named Announcements, Campus, Events, General, and Help, each with a unique UUID `id`, a unique `slug`, and a non-empty `description`.
2. WHEN the GhostBoard_App loads and the Boards are available, THE Board_Navigator SHALL list all Boards in the order Announcements, Campus, Events, General, Help.
3. WHEN the GhostBoard_App loads and the Boards are available, THE GhostBoard_App SHALL select the Announcements Board as the Active_Board.
4. WHEN the user activates a Board in the Board_Navigator, THE GhostBoard_App SHALL set that Board as the Active_Board and THE Post_Feed SHALL show only Posts whose `boardId` equals the Active_Board `id`.
5. THE Board_Navigator SHALL mark the Active_Board with `aria-current` and with a visible text or icon marker in addition to color.
6. WHEN the Active_Board has zero Posts, THE Post_Feed SHALL display an empty state naming the Active_Board and inviting the user to write the first Post.
7. WHILE the viewport width is below 768 CSS pixels, WHEN the user activates a Board in the Board_Navigator, THE Board_Navigator SHALL close.
8. THE Board_Navigator SHALL be operable with the keyboard alone.
9. THE Mock_Repository SHALL seed at least one Board chosen from Campus, Events, General, and Help with zero Posts so that the empty state is reachable without creating data.
10. THE Mock_Repository SHALL seed the Announcements Board with at least one Post so that the default Active_Board on load is not empty.
11. THE Mock_Repository SHALL use these fixed Board `id` values, which are UUID-compatible (version 4 shape): Announcements `00000000-0000-4000-8000-000000000001`, Campus `00000000-0000-4000-8000-000000000002`, Events `00000000-0000-4000-8000-000000000003`, General `00000000-0000-4000-8000-000000000004`, Help `00000000-0000-4000-8000-000000000005`.
12. THE Board `id` values and slugs in criterion 11 and criterion 1 SHALL be reused unchanged by the later Dexie seed data and the later Supabase seed migration.

### Requirement 3: Post feed

**User Story:** As a community member, I want to read the posts of a board in a predictable order, so that I can follow the conversation.

#### Acceptance Criteria

1. THE Post_Feed SHALL display for each Post the `authorLabel`, `title`, `content`, and `clientCreatedAt` timestamp.
2. WHEN a Post has one or more `tags`, THE Post_Feed SHALL display each tag as text.
3. WHEN a Post has zero `tags`, THE Post_Feed SHALL omit the tag list for that Post.
4. THE Post_Feed SHALL sort Posts by `clientCreatedAt` descending, comparing the epoch-millisecond values parsed from the timestamps, and THE Post_Feed SHALL break ties by `mutationId` ascending, comparing UTF-16 code units and not locale-aware collation.
5. FOR ALL arrays of Posts, sorting the array and then sorting the result again SHALL produce the same order, and THE sorting function SHALL return the same order for any permutation of the input (idempotence and confluence properties).
6. THE Post_Feed SHALL use `mutationId` as the React key for each Post.
7. THE Post_Feed SHALL render `title`, `content`, `authorLabel`, and tags as plain text through React and SHALL NOT use `dangerouslySetInnerHTML`.
8. THE Post_Feed SHALL render the timestamp in a `time` element with a machine-readable `datetime` attribute and SHALL format the visible value identically for identical timestamps.
9. WHEN a Post has a non-null `syncStatus`, THE Post_Feed SHALL display the matching Sync_Badge for that Post.
10. WHEN a Post has a null `syncStatus`, THE Post_Feed SHALL display a LOCAL DEMO label for that Post and SHALL omit the Sync_Badge.
11. WHEN a long unbroken string appears in `title` or `content`, THE Post_Feed SHALL wrap the string inside the Post container without horizontal overflow.
12. THE Mock_Repository SHALL store every `clientCreatedAt` value, including seed values, as a Canonical_Timestamp.
13. WHEN `content` contains newline characters, THE Post_Feed SHALL display the line breaks.

### Requirement 4: Post composer and validation

**User Story:** As a community member, I want to write a post with a title and body, so that I can share a message on the selected board.

#### Acceptance Criteria

1. THE Post_Composer SHALL provide a labeled title input, a labeled content textarea, and a submit button that names the Active_Board.
2. THE Post_Validator SHALL accept a title only when the Character_Count of the title is 1 to 100.
3. THE Post_Validator SHALL accept content only when the Character_Count of the content is 1 to 2000.
4. IF the title or content is empty or contains only Whitespace, THEN THE Post_Validator SHALL reject the value with a field-specific error message.
5. IF the Character_Count of the title exceeds 100 or the Character_Count of the content exceeds 2000, THEN THE Post_Validator SHALL reject the value with a field-specific error message that states the limit.
6. IF Post_Input is invalid when the user submits, THEN THE Post_Composer SHALL display each field error next to its field, SHALL link each error to its field through `aria-describedby`, SHALL move keyboard focus to the first invalid field, SHALL keep the entered values, and SHALL NOT call the Post_Repository.
7. WHEN the user submits valid Post_Input, THE Post_Composer SHALL send the trimmed title, the trimmed content, and the Board `id` of the Board that was the Active_Board at submission time to the Post_Repository.
8. WHEN the Post_Repository returns the created Post for the Active_Board, THE Post_Feed SHALL display the Post without a page reload, THE Post_Composer SHALL clear both fields and any error messages for that Board, and THE GhostBoard_App SHALL announce through a polite live region that the Post was added to that Board.
9. WHILE a submission is awaiting the Post_Repository, THE Post_Composer SHALL disable the submit button and SHALL show a submitting indicator with text.
10. IF the Post_Repository returns a Repository_Error on creation, THEN THE Post_Composer SHALL keep the entered title and content unchanged and SHALL display an error message stating that the Post was not created.
11. WHEN the Post_Repository creates a Post, THE Mock_Repository SHALL generate one UUID `mutationId` for that Post and SHALL NOT change the `mutationId` afterwards.
12. WHEN the Post_Repository creates a Post, THE Mock_Repository SHALL set `authorLabel` to GUEST, `tags` to an empty array, `origin` to `local-demo`, `syncStatus` to null, and `clientCreatedAt` to the current time as a Canonical_Timestamp.
13. IF a Post_Input value is invalid, THEN THE Mock_Repository SHALL validate the value again and return a Repository_Error of kind `validation` instead of creating a Post.
14. THE Post_Composer SHALL provide a character counter for each field that shows the current Character_Count and the limit.
15. WHEN the user changes the Active_Board, THE Post_Composer SHALL keep any unsubmitted Post_Input.
16. WHILE a submission for a Board is awaiting the Post_Repository, WHEN the user submits the Post_Composer again by any means, including the Enter key in the title input, THE Post_Composer SHALL ignore the additional submission and SHALL call the Post_Repository only once for that Post_Input.
17. THE GhostBoard_App SHALL keep the submitting state, the field errors, and the non-field error of the Post_Composer separately for each Board, so that a state belonging to one Board is not displayed while another Board is the Active_Board.
18. WHEN the Post_Repository returns a created Post for a Board that is not the Active_Board, THE GhostBoard_App SHALL clear the draft of that Board, SHALL NOT add the Post to the displayed Post_Feed, and THE Post_Feed SHALL show that Post when the user later selects that Board.
19. IF the Post_Repository returns a Repository_Error for a Post creation for a Board that is not the Active_Board, THEN THE GhostBoard_App SHALL keep the draft of that Board unchanged and SHALL display the non-field error when the user later selects that Board.
20. THE Post_Validator SHALL count Character_Count in Unicode code points, SHALL NOT normalize newlines in `content` or `title`, SHALL store newline characters exactly as entered, and SHALL apply trimming to the start and end of the value only.
21. THE Post_Composer SHALL NOT set the native `maxlength` attribute on the title input or the content textarea, because `maxlength` counts UTF-16 code units and would conflict with code-point validation.
22. THE Post_Validator SHALL be the authoritative length check, and THE Post_Composer SHALL show the Character_Count and limit of each field in a visible counter.

### Requirement 5: Application status display

**User Story:** As a community member, I want honest status information, so that I know what the app can and cannot do right now.

#### Acceptance Criteria

1. WHEN the GhostBoard_App starts, THE Connectivity_Monitor SHALL set the Connectivity_State from `navigator.onLine`.
2. WHEN the browser fires the `online` event, THE Connectivity_Monitor SHALL set the Connectivity_State to `online`.
3. WHEN the browser fires the `offline` event, THE Connectivity_Monitor SHALL set the Connectivity_State to `offline`.
4. WHEN the GhostBoard_App unmounts, THE Connectivity_Monitor SHALL remove its `online` and `offline` event listeners.
5. THE Status_Bar SHALL display the Connectivity_State as the text ONLINE or OFFLINE together with an icon.
6. THE Status_Bar SHALL display the Data_Mode as the text LOCAL DEMO MODE together with an icon.
7. THE Status_Bar SHALL describe the Connectivity_State as the browser network state and SHALL NOT state or imply that a remote server is reachable.
8. THE Status_Bar SHALL state that Posts are stored in memory on this device only and are lost when the page reloads.
9. THE Status_Bar SHALL NOT display a last-sync time, a pending count, or a synchronization success message.
10. THE Post_Feed SHALL label Posts with `origin` equal to `mock-seed` as sample data and Posts with `origin` equal to `local-demo` as created locally in demo mode.
11. THE GhostBoard_App SHALL provide a Sync_Badge component that renders the labels PENDING, SYNCING, SYNCED, and FAILED, each with a distinct icon.
12. THE Sync_Badge SHALL convey each Sync_Status through text and icon, and SHALL NOT convey it through color alone.
13. THE GhostBoard_App SHALL render no disabled or placeholder control for AI Digest, Ghost Mode, retry sync, or any other future synchronization feature.
14. WHILE the Connectivity_State is `offline`, THE Post_Composer SHALL remain enabled and SHALL create Posts in memory.

### Requirement 6: Repository abstraction

**User Story:** As a developer, I want components to use a small repository contract, so that Dexie can replace the mock without UI refactoring.

#### Acceptance Criteria

1. THE Post_Repository SHALL expose an operation to list Boards, an operation to list Posts by Board `id`, and an operation to create a Post from a Board `id`, a title, and a content string.
2. THE Post_Repository operations SHALL return Promises that resolve with a typed result of either a success value or a Repository_Error.
3. THE Repository_Error SHALL carry a `kind` from a fixed set that includes `validation`, `not-found`, and `unavailable`, plus a user-readable `message`.
4. THE Post_Repository interface and the domain types SHALL NOT import from `@supabase/supabase-js`, `dexie`, or any browser storage API.
5. THE React components SHALL obtain the Post_Repository through one injection point in `src/app/` and SHALL NOT import the Mock_Repository directly.
6. IF a Post is requested for a Board `id` that does not exist, THEN THE Mock_Repository SHALL return a Repository_Error of kind `not-found` and SHALL NOT create a Post.
7. THE Mock_Repository SHALL return fictional seed data only.
8. WHERE a test configures failure injection, THE Mock_Repository SHALL return a Repository_Error of the configured kind for the configured operation.
9. WHERE a test configures an artificial delay, THE Mock_Repository SHALL resolve the configured operation after that delay.
10. THE Mock_Repository SHALL return copies of stored Posts so that callers cannot mutate repository state.
11. FOR ALL valid Post creations, creating a Post and then listing Posts for its Board SHALL return a list containing a Post with the same `mutationId` and `boardId`, and with `title` and `content` equal to the trimmed values of the input (round-trip property).
12. WHERE the Test_Build is running AND the page URL contains the query parameter `testHooks=1`, THE GhostBoard_App SHALL expose the Test_Hooks_Interface on `window.__ghostboardTestHooks`, bound to the single Mock_Repository instance.
13. IF the build is a Normal_Build, THEN THE GhostBoard_App SHALL NOT expose `window.__ghostboardTestHooks`, even when the page URL contains `testHooks=1`.
14. IF the page URL does not contain `testHooks=1`, THEN THE GhostBoard_App SHALL NOT expose `window.__ghostboardTestHooks`, even in the Test_Build.
15. THE GhostBoard_App SHALL install the Test_Hooks_Interface inside a lifecycle effect that removes it in its cleanup function, and SHALL NOT install it during render or inside a `useState` lazy initializer.
16. WHILE the GhostBoard_App renders inside React `StrictMode`, THE GhostBoard_App SHALL leave exactly one Test_Hooks_Interface bound to the single Mock_Repository instance after the mount, cleanup, and remount cycle.

### Requirement 7: Loading, empty, and error states

**User Story:** As a community member, I want clear feedback when data loads, is missing, or fails, so that I never lose input or guess what happened.

#### Acceptance Criteria

1. WHILE the Boards are loading, THE Board_Navigator SHALL display a loading state with text.
2. WHILE the Posts of the Active_Board are loading, THE Post_Feed SHALL display a loading state with text.
3. IF listing Boards returns a Repository_Error, THEN THE Board_Navigator SHALL display the error message and a Retry button that repeats the operation.
4. IF listing Posts returns a Repository_Error, THEN THE Post_Feed SHALL display the error message and a Retry button that repeats the operation.
5. WHEN more than one Post list request has been issued, including requests caused by switching the Active_Board or by pressing Retry, THE Post_Feed SHALL apply only the response of the most recently issued request and SHALL discard the response of every earlier request, regardless of the order in which the responses arrive.
6. WHEN loading completes, an empty state appears, or a Post is added, THE GhostBoard_App SHALL announce the change through a polite live region, and WHEN an error appears, THE GhostBoard_App SHALL announce the error through an element with `role="alert"`, and THE GhostBoard_App SHALL announce each message through exactly one of these two mechanisms.
7. IF any Post_Repository operation fails (listing Boards, listing Posts, or creating a Post), THEN THE GhostBoard_App SHALL keep every draft title and draft content value previously entered for any Board unchanged, using the per-Board draft state of Requirement 4 criterion 17 and no global state library.
9. IF listing Boards fails before any Active_Board exists, THEN THE GhostBoard_App SHALL render no Post_Composer and SHALL NOT create a draft for any Board, and no requirement SHALL treat that state as holding a draft.
8. WHILE the GhostBoard_App renders inside React `StrictMode` in development, THE GhostBoard_App SHALL finish loading Boards and Posts, SHALL display each Post exactly once, and SHALL use one Post_Repository instance for the lifetime of the page.

### Requirement 8: Design system and visual identity

**User Story:** As a community member, I want a readable retro terminal look, so that the app feels like a BBS without hurting readability.

#### Acceptance Criteria

1. THE GhostBoard_App SHALL define Design_Tokens as CSS custom properties for background, surface, text, green phosphor primary accent, amber warning accent, error color, border, focus ring, spacing, and font family.
2. THE GhostBoard_App SHALL use a dark background, a green phosphor primary accent, an amber warning accent, and a monospace font stack made of system fonts.
3. THE GhostBoard_App SHALL meet a contrast ratio of at least 4.5:1 for body text and at least 3:1 for non-text interface boundaries and focus indicators.
4. THE GhostBoard_App SHALL apply any scanline effect through CSS only, at low opacity, and SHALL NOT place the effect over text in a way that intercepts pointer events.
5. WHILE the user agent reports `prefers-reduced-motion: reduce`, THE GhostBoard_App SHALL disable animations, transitions, and scanline motion.
6. THE GhostBoard_App SHALL show a visible focus indicator on every interactive element.
7. THE GhostBoard_App SHALL use `lucide-react` for icons and SHALL NOT load external fonts, images, scripts, or stylesheets at runtime.
8. THE GhostBoard_App SHALL replace the light-theme starter values in `src/index.css` with the Design_Tokens.
9. THE GhostBoard_App SHALL mark decorative icons `aria-hidden` and SHALL give icon-only controls an accessible name.
10. THE GhostBoard_App SHALL NOT add a UI framework, CSS framework, or global state library.

### Requirement 9: Code structure and type safety

**User Story:** As a developer, I want clear boundaries, so that later specs can add persistence and sync without rewriting the UI.

#### Acceptance Criteria

1. THE GhostBoard_App SHALL keep domain types in `src/types/`, repository contracts and the Mock_Repository in `src/db/repositories/`, Post validation in `src/lib/`, Post sorting in a pure module in `src/features/posts/`, board and post UI in `src/features/boards/` and `src/features/posts/`, the Connectivity_Monitor and Sync_Badge in `src/features/sync/`, shared UI in `src/components/`, and composition in `src/app/`, and THE Post_Validator and the sorting function SHALL be testable without React.
2. THE GhostBoard_App SHALL NOT create `src/hooks/` or any other new top-level directory under `src/`.
3. THE `src/App.tsx` file SHALL only compose the app entry component and SHALL NOT contain feature logic.
4. THE GhostBoard_App source SHALL compile under TypeScript strict mode without `any` unless a one-line comment justifies it.
5. THE GhostBoard_App source SHALL model Sync_Status, Post_Origin, Data_Mode, Connectivity_State, and Repository_Error `kind` as string-literal unions and SHALL NOT use `enum`.
6. THE GhostBoard_App SHALL pass `npm run lint` and `npm run build` after this feature.
7. THE GhostBoard_App SHALL name files in `kebab-case.ts` and React component files in `PascalCase.tsx`.
8. THE GhostBoard_App SHALL keep persistence, Supabase, and retry logic out of React components.
9. THE source files in `src/db/` and `src/lib/` SHALL NOT import from `src/features/`, `src/components/`, or `src/app/`.
10. THE `npm run typecheck` script SHALL type-check the files in `src/`, the files in `tests/`, `vitest.config.ts`, and `playwright.config.ts`.
11. THE `npm run check` script SHALL run lint, type check, build, unit tests, and property tests.
12. THE setup task SHALL ensure `.gitignore` contains the entries `node_modules/`, `dist/`, `.env`, `.env.*`, `!.env.example`, `test-results/`, `playwright-report/`, `playwright/.cache/`, and `coverage/`.
13. THE `.gitignore` file SHALL NOT ignore `.kiro/`, `docs/`, or `package-lock.json`.
14. THE GhostBoard_App repository SHALL NOT contain real credentials in any committed file.
15. WHERE this document or a design uses a React element return type, THE type SHALL be `ReactElement` or `ReactNode` imported through `import type` from `react`, and SHALL NOT be the global `JSX.Element`.

### Requirement 10: Automated tests

**User Story:** As a developer, I want automated tests of the shell behavior, so that regressions are caught.

#### Acceptance Criteria

1. THE test suite SHALL include Vitest tests in `tests/unit/` covering board filtering (the pure repository and filter logic, with no UI), deterministic Post ordering, valid Post creation, empty title rejection, empty content rejection, maximum title and content lengths, whitespace-only rejection, stable `mutationId` values, and Repository_Error handling.
2. THE test suite SHALL include Vitest boundary tests for titles with a Character_Count of 100 and 101 and content with a Character_Count of 2000 and 2001, including strings that contain code points outside the Basic Multilingual Plane.
3. THE test suite SHALL include fast-check tests in `tests/properties/` for the sort idempotence and permutation-independence property, the creation round-trip property, and the property that every created Post has a unique valid UUID `mutationId`.
4. THE test suite SHALL include Playwright tests in `tests/e2e/` for application startup, board navigation, Post creation, form validation, and Mobile_Viewport layout without horizontal overflow.
5. THE Mobile_Viewport Playwright test SHALL assert that `document.documentElement.scrollWidth` does not exceed the viewport width.
6. THE test suite SHALL NOT claim or assert offline persistence, reload persistence, synchronization, or Service Worker behavior.
7. THE test suite SHALL be written so that each test fails when the behavior it covers is reverted.
8. THE test suite SHALL mock only external boundaries (clock, randomness, browser events) and SHALL test the real Post_Validator and Mock_Repository logic without replacing them.
9. IF a test cannot be executed in the current environment, THEN the task report SHALL state NOT VERIFIED with the reason.
10. IF the test suite contains any single test that claims or asserts a behavior prohibited by criterion 6 (for example offline persistence), THEN the task report SHALL record the test suite as non-compliant with criterion 6 as a whole, and the task report SHALL NOT record partial compliance.
11. THE test suite SHALL include automated tests of the loading state, the error state with Retry, the empty state, the submitting state, the Composer field errors, and the four Sync_Badge states (PENDING, SYNCING, SYNCED, FAILED), each asserting visible text and, where specified, the accessible attributes.
12. THE test suite SHALL include a Playwright test that sets the browser context offline and online and asserts that the Status_Bar changes between OFFLINE and ONLINE and that the Post_Composer stays enabled, and THE test SHALL NOT assert persistence across reload or synchronization.
13. THE test suite SHALL include tests that cover Requirement 4 criteria 16, 18, and 19 and Requirement 7 criterion 5, using the Mock_Repository delay and failure injection.
14. THE test suite SHALL include a test that renders the GhostBoard_App inside React `StrictMode` and asserts Requirement 7 criterion 8.
15. THE test suite SHALL include a Playwright test that emulates `prefers-reduced-motion: reduce` and asserts that animations and scanline motion are disabled.
16. THE task report SHALL record a computed contrast ratio for each text and background Design_Token pair, and for each focus indicator and non-text boundary pair, and SHALL state NOT VERIFIED for any pair that is not computed.
17. THE test suite SHALL NOT assert the relative order of two Posts created within the same millisecond.
18. IF a requirement in this document has no automated test, THEN the task report SHALL list that requirement as NOT VERIFIED with the reason.
19. THE test suite SHALL include Playwright tests for UI board selection (activating a Board in the Board_Navigator updates the Active_Board, the Post_Feed, and `aria-current`), separate from the Vitest filtering tests in criterion 1.
20. THE test suite SHALL include an acceptance test that loads a Normal_Build production output with the query parameter `testHooks=1` and asserts that `window.__ghostboardTestHooks` is undefined.
21. THE Playwright tests that need failure or delay injection SHALL run against a dedicated Test_Build, and THE Playwright configuration SHALL set `VITE_GHOSTBOARD_TEST_HOOKS` to `true` consistently for both the dev server and the preview server that serve those tests, and SHALL serve the test from a Normal_Build for the test in criterion 20.

## Non-Functional Requirements

- **NFR-01 Accessibility:** Semantic HTML, labeled controls, keyboard operability, visible focus, and text labels for status (Requirements 1, 5, 8).
- **NFR-02 Responsiveness:** Layout works from 320 to 1920 CSS pixels with no horizontal page overflow (Requirement 1).
- **NFR-03 Reduced motion:** Motion and scanline effects stop under `prefers-reduced-motion: reduce` (Requirement 8).
- **NFR-04 Security:** All user and seed text renders as plain text. No secrets, Supabase calls, or LLM calls exist in this feature (Requirements 3, 6).
- **NFR-05 Offline-readiness of assets:** No runtime external fonts, images, or scripts, so later PWA caching stays simple (Requirement 8).
- **NFR-06 Dependencies:** No new runtime dependencies. Existing `react`, `zod`, and `lucide-react` are sufficient. Test-only additions are covered in the assumptions below.
- **NFR-07 Performance:** The Mock_Repository seed data stays small (about 5 Boards, 15 to 25 Posts) so rendering is not a concern. No virtualization is needed.
- **NFR-08 Maintainability:** Pure logic is testable without React, a browser, or storage (Requirement 9).
- **NFR-09 Honesty of claims:** The UI, README text, and tests describe only what exists: in-memory demo data, no persistence, no server sync.

## Scope Boundaries

### In scope

- App_Shell layout, board navigation, Post_Feed, Post_Composer, Status_Bar.
- Domain types, Zod validation, Post sorting, `Post_Repository` interface, Mock_Repository.
- Connectivity_Monitor based on browser events.
- Sync_Badge component for all four Sync_Status values (display only).
- Design_Tokens and global styles.
- Vitest, fast-check, and Playwright tests for the above, plus the test scripts and configuration those tests need.
- Documentation of future schema impacts in this document.

### Out of scope

- IndexedDB or Dexie persistence, and any use of `localStorage` or `sessionStorage` for Posts.
- Service Worker registration, PWA manifest, and offline application caching.
- Outbox, real synchronization, retry logic, and backoff.
- Supabase database, Auth, RLS, migrations, and `.env` handling.
- AI Digest and Edge Functions.
- Realtime subscriptions, post editing or deletion, attachments, direct messages, user profiles, administrative dashboards, notifications.
- Enabling TypeScript `strict` in `tsconfig.app.json` (tracked as a separate setup change, see assumptions).
- Ghost Mode behavior and resettable demo data (P1 items). No related disabled or placeholder controls appear in the UI.

## Assumptions, inconsistencies and missing information

### A. Post model: `title` and `tags` versus the plan and steering

| Source | Observation |
|---|---|
| `docs/ghostboard-kiroween-plan.md` section 3.4 (server `posts` table) | Columns are `mutation_id`, `board_id`, `author_id`, `author_label`, `content`, `client_created_at`, `created_at`. No `title` or `tags`. |
| Plan section 3.5 and `architecture.md` (`LocalPost`) | `mutationId, boardId, authorLabel, content, clientCreatedAt, syncStatus, lastError?`. No `title` or `tags`. |
| Plan section 8.1 wireframe and section 3.7 digest sample | Posts are shown with a headline (for example "NETWORK MAINTENANCE") and the digest uses `title` per announcement and a `topics` list. The plan UI therefore assumes post titles. |
| `security.md` | Server check is content length 1 to 2000. Says nothing about title or tags. |

Resolution proposed in this spec:

1. The shell `Post` type is a superset of `LocalPost`. It adds `title: string`, `tags: string[]`, and `origin`, and it types `syncStatus` as nullable. `lastError` is not part of the shell model because no sync exists yet.
2. `title` is required in the shell (1 to 100 trimmed characters). `tags` is read-only data in this feature: seed Posts may carry tags and new Posts get `[]`. The Post_Composer has no tag input because the user specified none.
3. Each tag is a plain string of 1 to 24 characters with at most 5 tags per Post when seeded. This limit is a proposal for the design phase and is not enforced by the composer here.
4. The existing steering and plan documents are not edited by this feature. When a later spec persists or syncs Posts, it must first update `architecture.md` (LocalPost, Dexie indexes) and the plan data model, as listed in section D.

### B. Sync status: steering union versus the reserved four states

- Steering (`architecture.md`) persists `syncStatus: pending | synced | failed`. This spec reserves PENDING, SYNCING, SYNCED, and FAILED (the status UI list in `coding-standards.md` and `product.md` also names SYNCING).
- Proposed reconciliation: the shared TypeScript union `SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed'` is lowercase and is the UI and domain type. `syncing` is a transient in-process state. The future persisted Dexie value stays `pending | synced | failed`, and the sync engine sets `syncing` only in memory (or maps an in-flight Outbox item to it). The design phase must make that mapping explicit.
- This feature never assigns a value to a real Post. Seed and locally created Posts have `syncStatus: null` ("not applicable, no sync backend"), because assigning `pending` or `synced` would falsely imply a queue or a server. The `null` value and the `origin` field are additions to the model the user listed. They are needed to satisfy "identify mock and local demo posts accurately" without a fake status. This needs user approval. The alternative (omit `syncStatus` on Posts and derive the label only from `origin`) is acceptable if the user prefers an exact match to the stated model.
- Sync_Badge is exercised with fixed props in component-level or e2e demo only for visual coverage. It is not driven by repository data in this feature.

### C. Other inconsistencies and missing information

1. **`src/hooks` directory.** It does not exist, and `coding-standards.md` says not to create top-level directories without need. The proposal in the user's notes lists `src/hooks/`. This spec places the connectivity hook in `src/features/sync/` (Requirement 9.2). Approve this or explicitly allow `src/hooks/`.
2. **Existing directories.** `src/app`, `src/components`, `src/db/repositories`, `src/features/{boards,digest,posts,sync}`, `src/lib`, `src/services`, and `src/types` already exist and are empty. `src/services` and `src/features/digest` are unused in this feature.
3. **TypeScript strict mode is not enabled.** `tsconfig.app.json` lacks `"strict": true`, while steering requires it as a separate small change. Assumption: that change happens before or independently of this feature, and code in this feature is written to be strict-clean either way. If it is not done first, Requirement 9.4 can be verified only by temporarily compiling with `--strict`. Confirm the ordering.
4. **Test tooling gaps.** `package.json` has Vitest, fast-check, and Playwright installed, but no `test`, `test:properties`, `test:e2e`, `typecheck`, or `check` scripts, no Vitest config, no Playwright config, and no `tests/` configuration. Steering says to add them in the task that first needs them, so this feature's tasks must add them. Playwright browsers may not be installed on the machine. If not, e2e results are reported NOT VERIFIED.
5. **Component tests.** No `jsdom`, `happy-dom`, or `@testing-library/react` is installed. Vitest unit and property tests in this spec therefore target pure logic and the Mock_Repository, which run in the Node environment. UI behavior is covered by Playwright. Adding a DOM test environment requires user approval.
6. **Playwright server.** Steering prefers `npm run build` then `npm run preview` for e2e. With no Service Worker in this feature, a dev server would also work. Assumption: the Playwright config starts the preview build. Confirm.
7. **Tailwind CSS is not installed.** The plan lists it, but steering says not to assume it. This spec uses plain CSS with CSS custom properties.
8. **Starter scaffolding.** `src/App.tsx`, `src/App.css`, `src/index.css`, and `src/assets/{hero.png,react.svg,vite.svg}` are Vite starter files with a light theme. `public/icons.svg` and `public/favicon.svg` are also starter assets. The shell replaces `App.tsx`, `App.css`, and `index.css`. Whether to delete unused starter assets is left to the design phase because deletion is not required by any requirement here.
9. **Post sort order.** The user asked for deterministic ordering by creation timestamp without a direction. Assumption: newest first, ties by `mutationId` ascending. Confirm. The plan wireframe also shows newest first.
10. **Timestamp field.** The user listed `clientCreatedAt` only. Server `created_at` does not exist in the shell, so the feed displays `clientCreatedAt`. Time zone handling (viewer local time versus UTC) is not specified. Assumption: display in the viewer's local time zone with an ISO value in the `datetime` attribute. Tests inject a fixed clock and fixed seed timestamps.
11. **Identifiers.** UUIDs come from `crypto.randomUUID()`, which needs a secure context (HTTPS or localhost). Mock Board IDs are fixed UUID literals so tests are deterministic. The `Board` model in the user's list has no `createdAt`. The server `boards` table has `created_at` with a default, which the shell does not need.
12. **Author label.** The composer has no author input, so new Posts use the placeholder GUEST. The plan's server default is also `GUEST`. Seed Posts use fictional labels.
13. **Mobile breakpoint.** 768 CSS pixels is an assumption. The user stated only "desktop and mobile".
14. **Mobile navigation pattern.** The user did not specify one. Assumption: a toggle button opens a navigation panel above the feed.
15. **"Local demo mode" semantics.** The user asked the indicator to distinguish Online, Offline, and Local demo mode. Assumption: Connectivity_State and Data_Mode are two independent indicators shown together (for example ONLINE and LOCAL DEMO MODE), because local demo mode describes the data source, not the network. Confirm that a combined single indicator is not wanted.
16. **Seed data content.** Not provided. All content must be fictional, relate to campus clubs and events, and contain no real personal data (`security.md`). At least one Board has no Posts, and at least one Post has tags and one has none.
17. **Digest and Ghost Mode.** The plan lists these as P1. Requirement 5.13 forbids placeholder or disabled controls for them. The Sync_Badge stays as the reserved display of sync states.
18. **Tag display filter.** Clicking a tag to filter is not requested and is out of scope.
19. **EARS note.** Requirements 3.5 and 6.11 use "FOR ALL" property statements for testability, following the project's property-testing guidance. They are the only criteria not in a strict EARS template.
20. **Language.** Steering and user-facing UI text are English. The plan document is Chinese and is the reference only.
21. **Length and whitespace.** Length is counted in Unicode code points after `trim()`. A string made only of characters that `trim()` keeps (for example U+200B) is valid. A future Supabase check must use the same rule or a stricter one, and the future migration must also trim `content`, because the plan's `char_length(content)` check does not.
22. **Timestamps.** All stored timestamps use the Canonical_Timestamp format. A future repository that reads PostgreSQL `timestamptz` values must normalize them to that format at its boundary.
23. **Post creation contract.** The repository creates the `mutationId`. A later spec that needs a caller-supplied `mutationId` changes `CreatePostInput` deliberately.

### D. Future database and local schema updates (documented only, no migrations in this feature)

When persistence and sync specs (`offline-first-posting`, `idempotent-sync`) are written, these changes are needed. None is implemented here.

1. **Server `public.posts`:** add `title text not null` with `check (char_length(btrim(title)) between 1 and 100)`, and add `tags text[] not null default '{}'` with a check on tag count (at most 5) and tag length (at most 24). Migration is a new file in `supabase/migrations/`, never a manual-only edit. Existing rows (none yet, because no migration exists) would need a title default if the table is created before this change.
2. **RLS:** the existing insert policy must also check the title length. The select policy needs no change. Update tests for the policies against a separate Supabase project.
3. **Idempotent duplicate reconciliation:** the server check that confirms an existing `mutation_id` is unaffected.
4. **Local Dexie `LocalPost`:** add `title` and `tags`. Keep the Dexie indexes from `architecture.md` (`&mutationId, boardId, clientCreatedAt, syncStatus`). A `tags` multi-entry index is optional and only needed if tag filtering is added. Persisted `syncStatus` remains `pending | synced | failed`, and `lastError` stays on `LocalPost` and `OutboxItem`.
5. **Client-server mapping:** the repository boundary maps camelCase to snake_case (`title`, `tags` need no renaming). `origin` is a UI and shell concept and is not stored on the server. The future Dexie repository must decide whether to persist `origin`. Proposed: it is not persisted, and Posts read from Dexie or Supabase never have `origin` `mock-seed`.
6. **Board IDs:** the mock Board UUIDs must match the UUIDs in the future seed migration so that Posts created in demo mode could reference real Boards. Slugs `announcements`, `campus`, `events`, `general`, `help` are the proposed stable keys. The plan's wireframe uses a `CAMPUS-ANNOUNCEMENTS` label and four boards, which conflicts with the five boards required here. The five-board list from this spec takes precedence.
7. **AI Digest (P1):** the digest schema can use `title` and `tags` as inputs. The Edge Function sends only text and timestamps (`security.md`), so `title`, `content`, and `clientCreatedAt` may be sent and `authorLabel` and user identifiers must not.
8. **Documentation updates:** when the above is approved, update `docs/ghostboard-kiroween-plan.md` section 3.4 and 3.5, and `.kiro/steering/architecture.md` (Data model), in the spec that introduces the schema change.

### E. Requirements this document deliberately excludes

- No claim that Posts persist across reload, work offline across sessions, or reach a server.
- No requirement for author input, tag input, editing, deleting, or searching.
- No performance targets beyond the small-data note in NFR-07 because no measurable need exists yet.
