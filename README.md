# Second Receipt

**Two $25 refunds. Three HTTP 200 responses. A $75 ledger.**

A late webhook retry can look successful even when it books a refund twice. Second Receipt checks committed SQLite rows against an independent expectation. Omega coordinates the Investigator, Reproducer and Reviewer. Tirion builds the project and drafts the repair. A human decides whether to merge.

[Open the public Morning Receipt](https://ijatinydv.github.io/second-receipt/) · The eight-hour run completed on December 21. In **18 cases** the total was right even though a refund went missing and a duplicate took its place. See the [case reconstruction](runs/public/night-20261220/Morning-Receipt.md), [timestamped run log](runs/public/night-20261220/events.jsonl), [raw JSONL](https://raw.githubusercontent.com/ijatinydv/second-receipt/main/runs/public/night-20261220/events.jsonl) and [audit](runs/public/night-20261220/audit.json).

The three Omega agents completed eight reviews. The campaign tested 56,382 synthetic histories with 1,804,224 HTTP requests and 3,524 django-payments samples. Recheck the evidence after `npm ci` and `npm run build` with `node dist/src/audit.js public night-20261220`.

GitHub requires an up-to-date pull request and the SonarCloud Code Analysis check on main, including for admins. Human review is recommended. The project does not automatically merge repairs.

### Try it in three minutes

1. Install Node 24 and run `npm ci` then `npm run compare`. Both receivers return success. Compare the committed totals.
2. Run `npm run dashboard` and open [Second Receipt](http://127.0.0.1:4173). Choose `refund-replay-01`, play the retry, then open **Morning Receipt**. This is a recorded short shift. All refunds are synthetic.
3. Inspect [draft PR #1](https://github.com/ijatinydv/second-receipt/pull/1), [SonarQube](https://sonarcloud.io/project/overview?id=ijatinydv_second-receipt) and [a Tirion fix for a Sonar finding](https://github.com/ijatinydv/second-receipt/commit/51757bc). Run `npm test` for the offline kill and resume test. The live version is under **Run or resume a shift**.

No keys are needed for these local checks. See [.env.example](.env.example) for optional configuration. Live shifts require Tirion sign-in and send synthetic evidence to the configured model.

## Compare two HTTP receivers

With Node 24, run `npm ci` then `npm run compare`. Each receiver listens only on loopback and processes three synthetic deliveries, A, B, then A again. Both return three HTTP 200 responses. The faulty receiver commits 7,500 cents in three rows. The correct receiver commits 5,000 cents in two rows. These are local ledger records. No payment is issued.

The comparison exits successfully when both the failure and the correct control are reproduced. Use `npm run coverage` for the unit and integration suite and its local LCOV report at `coverage/lcov.info`. The CLI comparison is a separate smoke test. [SonarQube Cloud](https://sonarcloud.io/project/overview?id=ijatinydv_second-receipt) tracks analysis of main.

## Reproduce a failure and test crash recovery

Run `npm run lab -- 42` with an unsigned 32-bit seed. The generator starts with a known failure pattern and inserts extra deliveries. The reducer removes unnecessary requests while retaining the duplicate of refund A. It repeats the reduced case three times and verifies both original and reduced sequences against the correct receiver. Delayed delivery here means another event intervenes before the retry.

The lab also starts separate Node processes and interrupts a local receiver before and after SQLite commit. It checks the exit code, loss of the HTTP response and persisted rows, then starts a fresh receiver on the same database and retries. Expect zero rows before retry in the first case, one in the second, and one after each retry. This measures application recovery. It does not demonstrate Omega checkpoint recovery.

## Run or resume a shift

With Node 24, installed dependencies and a signed-in Tirion CLI, run `npm run night -- demo-01`. Use a fresh ID for each new experiment. The same ID resumes the previous shift. Run from the repository root. The model calls consume your configured quota.

1. Omega runs an Investigator that selects a seed. The Reproducer submits synthetic HTTP deliveries, minimizes the mismatch and explains the observed rows.
2. Headless Tirion drafts a SQLite migration in a temporary workspace. The worker accepts only one merchant-scoped unique index. The lab pairs it with the existing conflict-safe writer on fresh databases. A missing index must reproduce the duplicate. Four checks cover the minimized failure, reversed order, merchant isolation and immediate redelivery.
3. The Reviewer receives the evidence and checks the public SonarQube Cloud analysis for the current Git revision. Failed checks, a dirty working tree or a stale or unavailable gate force a hold. Approval means the synthetic proposal is ready for human inspection. No production data, existing duplicate cleanup, pull request or automatic merge is involved. The repository's SonarQube result covers the baseline only. A finished shift retains its original verdict. Start a fresh ID after a new scan.

For a recovery test, terminate the Node workflow after the Investigator completes while the Reproducer is working. Run the same command again. Check `runs/shifts/demo-01/events.jsonl` for the resume and one completion per step. Omega saves a checkpoint after each step. The harness also stores completed outputs and reuses a validated SQL file. Interrupted work may run again, including a model call interrupted before its output was saved. An exclusive SQLite lock prevents concurrent writers. Each step gets at most two attempts per invocation. Keep the local shift directory private and intact.

## Optional draft pull request

Only a maintainer of this repository should run `npm run night -- shift-01 --draft`. This explicitly publishes a branch and a draft PR to `ijatinydv/second-receipt` using authenticated GitHub CLI. Use a clean checkout of current main and a lowercase shift ID. The default command remains local. No command merges a PR.

The draft adds only `src/proposal.ts`. The synthetic candidate reads that module as validated data and replays the ledger before and after the migration. The four controls must pass. The workflow checks the official SonarQube app on the draft head and validates the base SHA. On a failed check with findings, Tirion gets one scoped revision request. A changed proposal must pass the controls again. If checks are pending, stale or unavailable, the draft remains on hold. Repeat the command with the same ID to reconcile publication and check again. See `pr-review.json` in the shift directory.

Run `npm test` for offline verification, including a real child-process termination and restart using test callbacks. This test does not call a model or publish anything.

## Independent payment control

The campaign uses [django-payments 4.1.0](https://pypi.org/project/django-payments/4.1.0/) with its [DummyProvider](https://django-payments.readthedocs.io/en/latest/backends.html). This is an open-source Django app running locally with synthetic USD payments. No live gateway, customer data or payment keys are involved.

From the repository root on Windows, after `npm ci`, set up the sibling environment once with Python 3.13.

```powershell
python -m venv ../payments-env
../payments-env/Scripts/python.exe -m pip install -r requirements.txt
npm run check:django
```

On Unix, use `../payments-env/bin/python` for the install. The smoke test exercises four trace orders. The shift launcher runs it before either mode. The standard dashboard and offline unit suite do not require Python.

Omega samples the first case in each group of 16, including the initial partial group in a rehearsal. The adapter uses that case's delivery order and starts fresh Django payment rows in memory.

| Symbol | Merchant | Order | Refund | USD |
| --- | --- | --- | --- | --- |
| A | A | 1 | A | 25 |
| B | A | 1 | B | 25 |
| C | B | 2 | A | 25 |
| D | A | 2 | D | 25 |

Second Receipt filters repeated merchant and refund ID pairs. It calls the payment app's refund API once per distinct pair, reloads the database row after each call and checks the balance and final status. Three initial balances of $50, $25 and $25 should reach zero. This checks compatibility with Django's refund lifecycle. It makes no claim about Django deduplicating webhooks or exhibiting the deliberately faulty receiver's behavior.

A failed payment control stops the campaign. The audit pairs each successful sample with the exact local case index and trace. The Morning Receipt reports Django samples separately from HTTP traffic.

## Rehearse an unattended shift

In PowerShell on Windows, use a fresh ID each time. Keep the laptop plugged in with its lid open. Run from a clean, dedicated checkout after `npm ci`. The launcher temporarily requests that Windows stay awake. It does not override a closed lid, manual sleep, restart or power loss.

```powershell
pwsh -NoProfile -File scripts/shift.ps1 -Mode rehearse -RunId trial-01
node dist/src/audit.js rehearse trial-01
```

Rehearsal uses one live model cycle and six campaign cases. The separate eight-hour mode requires both `-Mode overnight` and `-ConfirmEightHours`. Nothing schedules itself. Run the audit after completion using the same mode and ID. Review the longest gap and any failures manually. The audit checks trace consistency and duration, and cannot establish whether a person intervened.

Omega runs sustained local batches of distinct delivery histories. Four refunds include two merchants sharing a refund ID. Each case sends 16 deliveries to each receiver. Request totals cover the paired campaign only. Mismatches count missing and extra ledger rows on the deliberately faulty fixture. A failed correct control stops the run. Each hour the Investigator, Reproducer and Reviewer use Tirion for a focused investigation alongside the local batches. A model outage is logged and the local batches continue. This command never publishes a PR.

Logs and summaries go under `runs/<mode>/<id>/`. Keep rehearsals separate from submission evidence. After an interruption preserve the partial run and start a fresh ID for a continuous interval. Inspect the selected evidence before publishing it.

## Run the first Omega agent

With Tirion installed and signed in, run `npm run investigator`. Omega runs an Investigator using the Tirion CLI as its model provider. A synthetic risk summary goes to the configured model and uses its quota. Only a validated seed and reason are accepted. The harness runs the local HTTP experiment and appends timestamped results to a new `runs/investigation-*.jsonl`. Inspect logs before sharing. This single investigation does not count as the six-hour run.

## Run

On Windows, install with `npm.cmd ci`, then use `npm.cmd test` or `npm.cmd run typecheck`. No credentials or environment variables are needed. Replay with `npm.cmd run replay -- faulty` or `npm.cmd run replay -- correct`. Each invocation creates and cleans up its own fresh temporary database; it never opens an existing user database. The faulty implementation receives A, B, A: the same refund A object is redelivered, both refunds are 2500 cents, and A and B have different IDs under the same merchant. Its unconstrained surrogate-key table commits all three rows. The correct fixture adds a unique index on merchant and refund ID.

After commit, a separate read-only observer compares all row values and multiplicities against an independent manifest containing exactly two literal records. It prints expected/actual counts and totals plus discrepancies; faulty replay exits 1 and correct replay exits 0. Tests cover A,A deduplication, repeated correct replay, same-ID refunds for two merchants, duplicate detection, and missing/wrong values.

Tirion built the ledger, observer, replay, receiver, HTTP comparison, crash harness, trace reducer, three Omega agents, workflow and repair worker. Codex assisted with research, demo capture, integration, workflow corrections, CLI wiring, independent verification, tests, coverage and documentation.

## Morning Receipt

Run `npm ci` with Node 24 and then `npm run dashboard`. Open [the local dashboard](http://127.0.0.1:4173). Choose a run, play the refund replay and open **Morning Receipt** to copy a summary or print a PDF. The synthetic ledger uses USD and the timeline uses IST. Gate results reflect the recorded run.

The server only reads evidence. It cannot start a campaign or merge a PR. When there are no local shifts it shows labeled examples from recorded synthetic shifts. For a separate campaign checkout, set `RECEIPT_EXTRA_ROOT` to its absolute path before starting the dashboard. Refresh to read new results. Rehearsals are separate from overnight evidence.

Tirion implemented the evidence reader, receipt, replay and dashboard tests. Codex integrated the local server, designed the dashboard shell and pixel landscape, refined the receipt and verified the UI. Run `npm run check:web` and `npm test` to check the project.


## Review campaign evidence

The campaign compares a faulty receiver against a corrected control. The independent repair shift creates the draft. A campaign never publishes a PR.

After building with `npm run build`, preview a completed rehearsal with `node scripts/export-evidence.mjs . trial-01 --preview-rehearsal`. This validates the log and prints a confirmation without writing files.

For a finished overnight run, use `node scripts/export-evidence.mjs ../tonight RUN_ID` from the dashboard checkout. Replace RUN_ID with the actual campaign ID. The only supported source locations are the project itself (`.`) and its sibling (`../tonight`). The exporter checks the event format, recorded times, totals, audit and completed reviews. It writes the original log, summary and Morning Receipt once under `runs/public/RUN_ID/`. The dashboard reads published runs on a clean checkout.

Inspect the full log, reviewer holds and gaps before sharing. A six-hour timestamp span alone cannot prove autonomy. If export fails, retain the originals and investigate the failure. Never substitute a rehearsal. The exporter cannot publish to GitHub.
