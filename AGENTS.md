# AGENTS.md — Allocators

## Project Overview
"Allocators" is a responsive web application built for **Cloudflare Workers** using **Hono** for `/api/*` routes, **React + TypeScript + Tailwind CSS** for the frontend, **Cloudflare D1** for SQLite storage, **Drizzle ORM** for schema and migrations, and **Better Auth** (with its `admin` plugin) for authentication and role checks.

## Core Engineering Rules
- **Keep scope tight:** Implement only what is requested for the current task. Do not add unrequested dependencies, extra frameworks, or speculative game mechanics unless explicitly asked.
- **Prefer simple, idiomatic solutions:** Avoid over-engineering or clever abstractions when straightforward code works cleanly.
- **Respect Cloudflare Workers constraints:** Instantiate the database client and Better Auth per request using `c.env` bindings—never share mutable DB/auth singletons across requests or rely on Node-only APIs unavailable in Workers.
- **Protect secrets:** Never commit `.dev.vars`, `.env*`, or credentials. Keep local secrets in `.dev.vars` and production secrets in Wrangler secrets.

## Database & Migrations Workflow (D1 + Drizzle)
- Treat `src/db/schema.ts` and `drizzle/migrations/` as the source of truth for schema changes.
- Whenever the schema changes:
  1. Generate SQL migrations via Drizzle Kit (`npx drizzle-kit generate`).
  2. Apply to local D1 via Wrangler (`npx wrangler d1 migrations apply <db-name> --local`).
  3. Update Worker binding types when `wrangler.jsonc` changes (`npx wrangler types`).
- Never edit already-applied migration files in place; add a new migration instead.

## Auth & Authorization Conventions
- Mount Better Auth handlers under `/api/auth/*`.
- Always verify session state server-side in Hono routes before returning user or admin data.
- Enforce admin-only routes strictly on the server by checking `session.user.role === "admin"` (returning `401` when unauthenticated and `403` when authenticated without the `admin` role).

## Git & GitHub Best Practices
- **Check state first:** Always check `git status` and recent commit/branch state before making broad changes or staging files.
- **Small, focused commits:** Group related changes into clean, logical commits with clear imperative messages (e.g., `Add initial D1 schema and auth routes`).
- **Protect secrets & local artifacts:** Never stage or commit `.dev.vars`, `.env` files, `.wrangler/`, local SQLite files, or build/dependency artifacts—verify `.gitignore` covers them.
- **Verify before committing:** Run typecheck/build checks (and local D1 migration checks when touching schema) before considering a task ready to commit.
- **Avoid destructive git commands:** Never run destructive history rewrites, hard resets, force-pushes, or untracked-file wipes unless explicitly instructed.

## Working Effectively & Conserving Quota
- **Plan before large edits:** For multi-file changes, outline the plan briefly, make targeted edits, and run typecheck/build/migration checks to verify.
- **Keep context focused:** Only read files relevant to the active task; avoid dumping huge logs or unrelated files into context.
- **Start fresh between milestones:** Recommend starting a new session when moving from initial POC setup to new feature slices (such as game state or leaderboards).
- **Report clearly:** Summarize what changed, list any commands you ran or that the user should run next, and flag any assumptions or manual steps required.
