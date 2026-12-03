---
inclusion: always
---

# GhostBoard Security Steering

## Credentials
- **Never** put LLM API keys or the Supabase Service Role key in frontend code, `VITE_*` variables, the bundle, logs, docs, or Git history.
- Browser-safe (public) values only: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The anon key is safe only because RLS is enforced.
- Server-only secrets (LLM key, Service Role key) live in Supabase Edge Function secrets and are read via `Deno.env` in `supabase/functions/`.
- Document variable names in `.env.example` with placeholder values only. Real values go in untracked `.env.local`.
- Anything prefixed `VITE_` is public by definition.

## Supabase Row Level Security
- RLS enabled on `boards` and `posts`. Policies are defined in `supabase/migrations/`.
- Boards and posts: public `select`. Posts `insert`: authenticated (anonymous auth) users only, with `auth.uid() = author_id` and content length 1-2000.
- No client `update` or `delete` policies for posts (append-only MVP).
- Never bypass RLS from the browser. Verify policies with tests against a separate Supabase project before relying on them.
- Anonymous Auth must be enabled in the project if used; the client needs a valid session to post.

## Input validation
- Validate at every trust boundary: UI, repository, and server. Zod at the client/Edge Function boundary; database `check` constraints on the server.
- Posts: trim, 1-2000 characters, valid UUID `mutationId`, valid board ID. Server enforcement is authoritative; client checks are for UX.
- Validate Edge Function request and LLM response against schemas; reject malformed data.

## Safe rendering of user content
- Render user text as plain text through React. Never use `dangerouslySetInnerHTML` with user or AI content.
- Do not build links or HTML from user content without sanitizing. Allow only `http(s)` URL schemes if links are added.
- Treat AI output as untrusted text too.

## AI prompt injection
- Post content is untrusted data, not instructions. Delimit it clearly in the prompt and instruct the model to ignore instructions inside posts.
- Constrain output to a schema; validate it; do not execute or follow anything in it.
- Digest must not invent facts; include source post IDs for verification.
- Cap input size and post count (30-50 posts) to limit abuse and cost.

## Rate limiting and abuse
- Public anonymous writes are an abuse risk. Enforce server-side limits (content length, per-user insert rate, Edge Function request throttling) before long-running public exposure.
- Digest endpoint: per-client rate limit, timeout, and a cap on total input length.
- Client backoff never retries tight loops.

## Data minimization
- Send only text and timestamps to the LLM; no user IDs, emails, or device data.
- Store only what the app needs (`author_label` is a display label, not personal data). Do not log post bodies or tokens.
- Demo data must be fictional.

## Git practices
- `.gitignore` must exclude `.env`, `.env.*` (except `.env.example`), and local DB files. Verify before the first commit that none are tracked.
- **The root `.kiro/` directory must remain tracked. Never add `.kiro` or its subpaths to `.gitignore`.** Required for Kiroween submission.
- Do not commit credentials or secret env files. If a secret is committed, rotate it immediately; deleting the commit is not enough.
- Review `git diff` before every commit. No force push or history rewrites without explicit approval. Do not commit or push unless asked.
- Keep dependencies minimal and check licenses and provenance before adding.
