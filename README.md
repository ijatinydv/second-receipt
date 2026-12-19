# Second Receipt

A small local synthetic, one-merchant refund ledger demonstrating idempotency failure and correction. It uses Node 24's built-in `node:sqlite`; no real payment data or external services are involved. Built with Tirion; the Omega packages are installed for the upcoming workflow milestone.

## Run

On Windows, install with `npm.cmd ci`, then use `npm.cmd test` or `npm.cmd run typecheck`. No credentials or environment variables are needed. Replay with `npm.cmd run replay -- faulty` or `npm.cmd run replay -- correct`. Each invocation creates and cleans up its own fresh temporary database; it never opens an existing user database. The faulty implementation receives A, B, A: the same refund A object is redelivered, both refunds are 2500 cents, and A and B have different IDs under the same merchant. Its unconstrained surrogate-key table commits all three rows. The correct fixture adds a unique index on merchant and refund ID.

After commit, a separate read-only observer compares all row values and multiplicities against an independent manifest containing exactly two literal records. It prints expected/actual counts and totals plus discrepancies; faulty replay exits 1 and correct replay exits 0. Tests cover A,A deduplication, repeated correct replay, same-ID refunds for two merchants, duplicate detection, and missing/wrong values.

Codex was used for research, recording, orchestration, review, verification and documentation. Agent workflow is deferred to the next milestone.
