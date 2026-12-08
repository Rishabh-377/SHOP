# Developing SHOP

SHOP is an existing full-stack store. Continue from the current application and preserve user work.

## Start here

- [Project context](PROJECT_CONTEXT.md) covers product scope and what has been verified.
- [Architecture](ARCHITECTURE.md) maps routes, data, payments, and configuration.
- [Roadmap](ROADMAP.md) sets priorities. [Tasks](TASKS.md) records execution status.
- [Bugs](BUGS.md) lists known defects and safe checks. [Changelog](CHANGELOG.md) records delivered changes from this handoff onward.

## Development rules

- Check Git status and local changes before editing when Git metadata is available. The handoff folder had no Git metadata. Preserve existing work and establish provenance before creating a new repository or importing a snapshot.
- Keep changes focused. Follow the existing Next.js App Router layout, TypeScript, `@/` imports, Tailwind, shared Prisma client, and existing server action and route handler conventions.
- Keep interactive UI in client components. Perform authorization, validation, pricing, and writes on the server. Treat server actions and route handlers as public entry points. Middleware redirects support navigation. Resource ownership and staff permissions belong at the data access or mutation boundary.
- Keep money in integer minor units. Maintain agreement between the displayed total, payment amount, and durable order snapshot. Account for retries, duplicate events, and concurrent inventory changes when editing checkout or fulfillment.
- Keep credentials, raw payment data, and personal data out of fixtures, logs, docs, and commits. Use synthetic identities and isolated SQLite copies or disposable staging resources for verification. Obtain explicit authorization before touching live services, running destructive database commands, or publishing anything externally.
- Add regression coverage when a defect escapes the existing suite. Exercise the affected feature through its normal entry point where possible. Record exact checks, outcomes, configuration assumptions, and outstanding verification.
- Update task and bug status when evidence changes. Add a changelog entry after a change is delivered and verified.

## Local checks

Use Node 20 as specified by CI. With dependencies installed, run `npm test`, `npm run lint`, `npx tsc --noEmit --incremental false`, and `npm run build` with the environment described in [Architecture](ARCHITECTURE.md). Use a temporary copy when build artifacts or test data would interfere with the user's work. The package seed command currently fails because `tsx` is absent. Seeding can overwrite some demo records. See [SHOP-001](BUGS.md#shop-001--fresh-setup-cannot-run-the-seed-command).
