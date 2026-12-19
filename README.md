# Second Receipt

A small local synthetic, one-merchant refund ledger demonstrating idempotency failure and correction. It uses Node 24's built-in `node:sqlite`; no real payment data or external services are involved. Built with Tirion; the Omega packages are installed for the upcoming workflow milestone.

## Compare two HTTP receivers

With Node 24, run `npm ci` then `npm run compare`. Each receiver listens only on loopback and processes three synthetic deliveries, A, B, then A again. Both return three HTTP 200 responses. The faulty receiver commits 7,500 cents in three rows. The correct receiver commits 5,000 cents in two rows. These are local ledger records. No payment is issued.

The comparison exits successfully when both the failure and the correct control are reproduced. Use `npm run coverage` for the unit and integration suite and its local LCOV report at `coverage/lcov.info`. The CLI comparison is a separate smoke test. [SonarQube Cloud](https://sonarcloud.io/project/overview?id=ijatinydv_second-receipt) tracks analysis of main.

## Reproduce a failure and test crash recovery

Run `npm run lab -- 42` with an unsigned 32-bit seed. The generator starts with a known failure pattern and inserts extra deliveries. The reducer removes unnecessary requests while retaining the duplicate of refund A. It repeats the reduced case three times and verifies both original and reduced sequences against the correct receiver. Delayed delivery here means another event intervenes before the retry.

The lab also starts separate Node processes and interrupts a local receiver before and after SQLite commit. It checks the exit code, loss of the HTTP response and persisted rows, then starts a fresh receiver on the same database and retries. Expect zero rows before retry in the first case, one in the second, and one after each retry. This measures application recovery. It does not demonstrate Omega checkpoint recovery.

## Run the first Omega agent

With Tirion installed and signed in, run `npm run investigator`. Omega runs an Investigator using the Tirion CLI as its model provider. A synthetic risk summary goes to the configured model and uses its quota. Only a validated seed and reason are accepted. The harness runs the local HTTP experiment and appends timestamped results to a new `runs/investigation-*.jsonl`. Inspect logs before sharing. This single investigation does not count as the six-hour run.

## Run

On Windows, install with `npm.cmd ci`, then use `npm.cmd test` or `npm.cmd run typecheck`. No credentials or environment variables are needed. Replay with `npm.cmd run replay -- faulty` or `npm.cmd run replay -- correct`. Each invocation creates and cleans up its own fresh temporary database; it never opens an existing user database. The faulty implementation receives A, B, A: the same refund A object is redelivered, both refunds are 2500 cents, and A and B have different IDs under the same merchant. Its unconstrained surrogate-key table commits all three rows. The correct fixture adds a unique index on merchant and refund ID.

After commit, a separate read-only observer compares all row values and multiplicities against an independent manifest containing exactly two literal records. It prints expected/actual counts and totals plus discrepancies; faulty replay exits 1 and correct replay exits 0. Tests cover A,A deduplication, repeated correct replay, same-ID refunds for two merchants, duplicate detection, and missing/wrong values.

Tirion built the ledger, observer, replay, receiver, HTTP comparison, crash harness, trace reducer and Omega Investigator. Codex assisted with research, demo capture, orchestration, review, corrections, CLI wiring, integration tests, coverage and documentation. The remaining agents and durable workflow are in development.
