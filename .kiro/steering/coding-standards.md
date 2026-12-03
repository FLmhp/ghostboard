---
inclusion: always
---

# GhostBoard Coding Standards

## TypeScript
- Strict mode is required. Current `tsconfig.app.json` does not set `"strict": true`; enabling it is a tracked setup task. Do it in its own small change and fix resulting errors, never suppress them.
- Keep existing flags: `verbatimModuleSyntax`, `erasableSyntaxOnly` (no enums, namespaces, or parameter properties; use string-literal unions and `as const`), `noUnusedLocals`, `noUnusedParameters`.
- Avoid `any`. If unavoidable, add a one-line comment explaining why. Prefer `unknown` plus narrowing, or Zod parsing at boundaries.
- Use `import type` for type-only imports.
- Model states as discriminated unions (e.g. sync status) instead of loose booleans.

## React
- Functional components and hooks only. No class components.
- Follow the Rules of Hooks and the installed `eslint-plugin-react-hooks` rules. Do not disable lint rules to pass.
- Components render and delegate. No IndexedDB, Supabase, or retry logic inside components.
- Handle loading, empty, and error states for every data view.

## Structure
- Feature-oriented: `src/features/{boards,posts,sync,digest}`; shared UI in `src/components`; persistence in `src/db` (+ `repositories/`); integrations and pure helpers in `src/lib`; orchestration in `src/services`; shared types in `src/types`; app wiring in `src/app`.
- Separate UI, business logic, and persistence. Business logic should be testable without React or a browser.
- Do not create new top-level directories without need.

## Errors
- Handle errors explicitly at boundaries (DB, network, parsing). Return typed results or throw typed errors; never an empty `catch`.
- Persist and show a user-meaningful `lastError`. Do not log secrets or full user content.

## Naming
- Files: `kebab-case.ts`; React component files `PascalCase.tsx`. Components and types `PascalCase`; functions and variables `camelCase`; constants `UPPER_SNAKE_CASE`; hooks `useThing`.
- Client code uses camelCase (`mutationId`); database columns use snake_case (`mutation_id`). Map at the repository/API boundary only.
- Boolean names read as predicates (`isOnline`, `hasPending`).

## UI and accessibility
- Semantic HTML, labeled form controls, visible focus, keyboard operability.
- Never convey status by color alone: pair text and icon (ONLINE, OFFLINE, PENDING, SYNCING, SYNCED, FAILED).
- Responsive from narrow phone to desktop. Respect `prefers-reduced-motion`. Keep contrast high; readability over retro effects.

## Change discipline
- Small, reviewable changes: one concern per change, with tests alongside.
- No premature abstractions and no new dependencies without clear need. Check what is already installed first.
- Do not reformat unrelated code. Use Prettier and `npm run lint`.
- Do not add features beyond the current spec.
- Windows + PowerShell is the dev shell: use PowerShell-compatible commands in docs and scripts (no `&&` assumptions, no `mkdir -p`).
