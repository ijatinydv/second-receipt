# Second Receipt

**Four $25 refunds. A $100 ledger. One refund missing.**

[Open the Morning Receipt](https://ijatinydv.github.io/second-receipt/) · [Timestamped run log](runs/public/night-20261220/events.jsonl) · [Audit](runs/public/night-20261220/audit.json) · [SonarQube Cloud](https://sonarcloud.io/project/overview?id=ijatinydv_second-receipt)

Second Receipt tests how payment systems handle repeated and reordered refund notifications. It checks each committed refund against an independent expectation. In **18 overnight cases**, a duplicate exactly offset a missing refund.

## Case #1,699 — would you approve this ledger?

| Ledger | First | Second | Third | Fourth | Total |
| --- | --- | --- | --- | --- | --- |
| Expected | D | B | A | **C** | $100 |
| Faulty | D | B | A | **D** | $100 |

Two merchants used the same refund ID. The faulty receiver skipped C and recorded D twice. [Reconstruct the case from log line 1,813](runs/public/night-20261220/Morning-Receipt.md) and see why the proposed fix pairs each refund ID with its merchant.

## Eight hours unattended · December 20–21, 2026

| What ran | Verified result |
| --- | --- |
| Synthetic refund histories | 56,382 across 1,804,224 local HTTP requests |
| Deliberately faulty receiver | 391,217 extra rows and 7,115 missing rows |
| Independent payment checks | 3,524 samples using the django-payments test provider |
| Agent reviews | 8 completed, zero agent or control failures |

No real funds moved. After the run, the evidence export rejected a file path. We retried the export and verified the copies byte for byte.

## Architecture

![Omega checkpoints the Investigator and Reproducer, Tirion drafts a repair and the Reviewer checks tests and SonarQube. Overnight, paired receivers feed an independent ledger observer, timestamped log and Morning Receipt.](docs/architecture.svg)

Omega coordinates three agents. The **Investigator** selects a scenario. The **Reproducer** reduces the failure to a short sequence. Headless Tirion drafts a SQLite migration in isolation. The **Reviewer** checks four behavioral tests and the SonarQube result for the current revision. Failed, stale or unavailable analysis puts the repair on hold.

The overnight campaign runs local tests continuously and calls the agents hourly. A separate repair workflow produced [draft PR #1](https://github.com/ijatinydv/second-receipt/pull/1) with its own SonarQube check. Only a human can merge.

## Try it locally

With **Node.js 24** and Git, run these commands without model credentials.

```sh
git clone https://github.com/ijatinydv/second-receipt.git
cd second-receipt
npm ci
npm run compare
node dist/src/audit.js public night-20261220
npm run dashboard
```

The comparison delivers A, B, then A again. Both receivers return three HTTP 200s. The faulty ledger records **$75** and the corrected ledger records **$50**. Open the [local dashboard](http://127.0.0.1:4173) to replay the case or print the Morning Receipt.

## Run the agents and pull the plug

Sign in to the Tirion CLI and use a clean checkout. Live calls use your model quota. Omega is included in the npm dependencies.

```sh
npm run night -- demo-01
```

Stop the process during the Reproducer step, then repeat the same command. Omega resumes from the last checkpoint. Check `runs/shifts/demo-01/events.jsonl` for one completed investigation and the resumed step. Interrupted work may repeat. Use a fresh ID for a new shift. For an offline recovery test, run `npm test`.

<details>
<summary>Rehearse or run your own eight-hour campaign</summary>

Use Windows, PowerShell 7 and Python 3.13 in a dedicated checkout after the setup above. Keep the machine awake. The rehearsal runs six cases and one live agent cycle.

```powershell
python -m venv ../payments-env
../payments-env/Scripts/python.exe -m pip install -r requirements.txt
npm run check:django
pwsh -NoProfile -File scripts/shift.ps1 -Mode rehearse -RunId trial-01
node dist/src/audit.js rehearse trial-01
```

To start a full eight-hour run and audit it on completion, use a fresh run ID.

```powershell
pwsh -NoProfile -File scripts/shift.ps1 -Mode overnight -RunId night-01 -ConfirmEightHours
node dist/src/audit.js overnight night-01
```

</details>

## AI tools

Tirion was the primary coding tool from the first ledger through the agent workflows and dashboard. Omega orchestrates the agents using Tirion as their model provider. OpenAI Codex assisted with research, implementation, integration, tests, verification, dashboard design, documentation and demo editing.
