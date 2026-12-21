# Morning Receipt · The $100 that balanced twice

**20 Dec 2026, 8:41:40 PM → 21 Dec, 4:41:40 AM IST** · 8 hours · Synthetic refunds only

[Open the interactive receipt](https://ijatinydv.github.io/second-receipt/) · [Full timestamped log](events.jsonl) · [Run totals](summary.json) · [Audit](audit.json)

## The total was right in 18 cases where the ledger was wrong

At 8:49 PM, case **1,699** showed why a total alone can miss a refund error. Four $25 refunds should have reached the ledger. We reconstructed the rows from the recorded delivery order and the faulty receiver's last-ID rule.

| Ledger | First | Second | Third | Fourth | Total |
| --- | --- | --- | --- | --- | --- |
| Expected | D | B | A | C | $100 |
| Faulty | D | B | A | **D** | $100 |

A and C share a refund ID across two merchants. The faulty receiver skipped C and accepted D twice. One extra $25 entry exactly offset one missing $25 entry. See log line 1,813, trace `DBACAACCACCAAACD`.

**Next decision** — Before approving [draft repair #1](https://github.com/ijatinydv/second-receipt/pull/1), require this trace to produce one row each for A, B, C and D. A $100 total alone would pass both ledgers. The earlier repair shift proposed a merchant-scoped unique index. Nothing was merged or deployed by the campaign.

## What happened overnight

| Evidence | Result |
| --- | ---: |
| Distinct delivery histories | 56,382 |
| HTTP requests across the two local receivers | 1,804,224 |
| Extra rows on the deliberately faulty receiver | 391,217 |
| Missing rows on the deliberately faulty receiver | 7,115 |
| Agent reviews / holds | 8 / 0 |
| Agent failures / control failures | 0 / 0 |
| Longest gap between events | 17.202 seconds |

Omega coordinated the Investigator, Reproducer and Reviewer using Tirion. Cases completed in successive one-hour windows were 8,260 · 6,868 · 6,859 · 6,887 · 6,886 · 6,913 · 6,853 · 6,856. The final case landed 0.4 seconds past eight hours and is included in the last window.

Thirteen cases tied for the largest discrepancy. The first, case 2,671, had 12 extra rows and one missing row. See log line 2,845, trace `DBACDABADABDBDBD`.

**Independent check.** Second Receipt sampled 3,524 histories. For each one it filtered 12 retries before calling the django-payments DummyProvider with four $25 refunds. All three stored balances reached zero. The discrepancies belong to our deliberately faulty receiver. The test used no customer funds.

**What went wrong.** After the campaign passed its audit, the export wrapper supplied a path the CLI would not accept. We reran the exporter privately and verified that the log and summary matched the originals byte for byte.

## Verify the run

[Campaign source at the recorded revision](https://github.com/ijatinydv/second-receipt/tree/6c2816673c619f878c83d93ebe6c83dc448357ce) · [Raw JSONL](https://raw.githubusercontent.com/ijatinydv/second-receipt/main/runs/public/night-20261220/events.jsonl)

Run `npm ci`, then `npm run build` and `node dist/src/audit.js public night-20261220` from the repository root. The audit checks the logged timeline and case sequence. It cannot independently prove that nobody intervened.
