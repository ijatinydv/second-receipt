# Second Receipt

A small local synthetic, one-merchant refund ledger demonstrating idempotency failure and correction. It uses Node 24's built-in `node:sqlite`; no real payment data or external services are involved. Built with Tirion; the Omega packages are installed for the upcoming workflow milestone.

## Compare two HTTP receivers

With Node 24, run `npm ci` then `npm run compare`. Each receiver listens only on loopback and processes three synthetic deliveries, A, B, then A again. Both return three HTTP 200 responses. The faulty receiver commits 7,500 cents in three rows. The correct receiver commits 5,000 cents in two rows. These are local ledger records. No payment is issued.

The comparison exits successfully when both the failure and the correct control are reproduced. Use `npm run coverage` for the unit and integration suite and its local LCOV report at `coverage/lcov.info`. The CLI comparison is a separate smoke test. [SonarQube Cloud](https://sonarcloud.io/project/overview?id=ijatinydv_second-receipt) tracks analysis of main.

## Run

On Windows, install with `npm.cmd ci`, then use `npm.cmd test` or `npm.cmd run typecheck`. No credentials or environment variables are needed. Replay with `npm.cmd run replay -- faulty` or `npm.cmd run replay -- correct`. Each invocation creates and cleans up its own fresh temporary database; it never opens an existing user database. The faulty implementation receives A, B, A: the same refund A object is redelivered, both refunds are 2500 cents, and A and B have different IDs under the same merchant. Its unconstrained surrogate-key table commits all three rows. The correct fixture adds a unique index on merchant and refund ID.

After commit, a separate read-only observer compares all row values and multiplicities against an independent manifest containing exactly two literal records. It prints expected/actual counts and totals plus discrepancies; faulty replay exits 1 and correct replay exits 0. Tests cover A,A deduplication, repeated correct replay, same-ID refunds for two merchants, duplicate detection, and missing/wrong values.

Tirion built the ledger, observer, replay, receiver and HTTP comparison. Codex assisted with research, recording, orchestration, review, HTTP integration tests, coverage and documentation. The autonomous agent workflow is a later milestone.
