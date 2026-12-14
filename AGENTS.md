<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Working in this repository

This is the sixtyoneeighty mail client. Next.js App Router serves mailbox pages and the Resend webhook. Better Auth identifies the active mailbox, and Drizzle stores messages in Postgres.

- Read [Architecture](docs/agents/architecture.md) before changing delivery, account access, or data ownership.
- Read [Code style](docs/agents/code-style.md) for module placement, formatter settings, and test patterns.
- Read [Lessons learned](docs/agents/lessons-learned.md) for verified mail delivery and deployment pitfalls.

From the repository root, run `pnpm typecheck`, `pnpm test`, and `pnpm build`. See the [README](README.md#checks) for the disposable Postgres setup required by integration tests. Keep local tests away from production mail and credentials. Check the Vercel project and owning team against the live domain before deploying.
