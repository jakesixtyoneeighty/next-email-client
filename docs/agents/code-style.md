# Code style

Use TypeScript and the repository's [Prettier configuration](../../.prettierrc). It organizes imports and sorts Tailwind classes. The [package scripts](../../package.json) define `pnpm format:check` and `pnpm typecheck`.

Keep recipient selection in [mail routing](../../lib/mail/routing.ts) and receipt-backed inbox writes in [inbound delivery](../../lib/mail/receive.ts). Reuse the existing per-mailbox transaction and unique receipt for delivery changes. For mailbox reads, follow the ownership filters in [the query layer](../../lib/db/queries.ts).

Use the built-in Node test runner with `tsx`. [Routing tests](../../tests/routing.test.ts) exercise aliases using synthetic addresses. The [mail integration test](../../tests/mail.integration.test.ts) exercises receipt replay, inbox coverage and send retries against disposable local Postgres, with a fake outbound provider. The [README](../../README.md#checks) has the test command and connection prerequisites.
