# Submission checklist: QDay Aevum Builder Challenge

Deadline: **2026-12-11 08:00 UTC (09:00 WAT)**. Deadlines are firm (official page, checked 2026-12-10).

## Requirements

| Requirement | Where | Status |
|---|---|---|
| One complete stablecoin payment flow | Supplier → invoice → maker-checker approval → wallet payment → independent verification → reconciliation, in the live app | Done (INV-2026-002 exact, INV-2026-003 partial) |
| Real tUSD8 settlement activity on Aevum Testnet | `0xcbf86475…3049`, `0x8c76c488…71a4` (+ proof of life `0x7d87f154…9704`), re-verified 2026-12-10 with `npm run verify-tx` | Done |
| Public source code | https://github.com/John-Capzz/settledesk (MIT) | Done: confirm the repo is public |
| Live deployment | https://settledesk-five.vercel.app | Done |
| Clear documentation | README (at-a-glance, evidence, run, tests, limitations), docs/architecture, decisions, aevum-test, deploy | Done |
| Clear demonstration | docs/demo-script.md (≈4:30) | **Record the video** |

## Before submitting

- [ ] Record the demo following [demo-script.md](demo-script.md). Plan B (existing verified payment) needs no new transaction.
- [ ] Upload the video (unlisted is fine) and check that it plays without signing in.
- [ ] Open the repo in a private/incognito window: public, README renders, licence visible.
- [ ] Open the live app in incognito: landing page → Try the demo → dashboard loads.
- [ ] Explorer links in the README open the three transactions.
- [ ] Submit on **DoraHacks**: https://dorahacks.io/hackathon/qday/detail (register and submit on the same page): project
      name **SettleDesk**, repo URL, live URL, video URL, short description (below), team details. Track: **Invoice Payments**.
- [ ] Diary note: if selected for the top 5, **at least one team member must attend the live 3–5 minute demo on
      Dec 15, 06:00 UTC** (a pre-recorded video can't replace attendance). The same demo script works live.

## Short description (paste-ready)

SettleDesk is supplier payment operations for stablecoins on QDay Aevum. A finance team approves a supplier invoice
(maker-checker), pays it in tUSD8 from its own wallet, and SettleDesk independently verifies the payment on Aevum: the
receipt must succeed with 3 confirmations, and only a tUSD8 Transfer event from the payer recorded on the payment to the
supplier's approved wallet counts. It then reconciles the transfer against the invoice (exact, partial, overpayment,
duplicate, wrong recipient, wrong token, reverted), opens an evidence-backed exception for anything that doesn't add up,
and lets a read-only AI assistant explain any record. Live evidence: an exact and a partial payment made through the
deployed app, verified on Aevum Testnet.

## Judging criteria: where to look

| Criterion (weight) | Evidence |
|---|---|
| Innovation and originality (20) | Settlement is proven from chain evidence and tied to the business obligation, not to a wallet's "sent". |
| UX and presentation (15) | Role dashboards, demo guide, pre-flight checks, invoice stepper, exception centre. |
| Technical quality and platform integration (15) | Receipt + Transfer-log verification on Aevum, chunked `eth_getLogs`, deterministic engine, 107 unit + 5 Postgres + 62 browser + 14 fork tests. |
| Real-world utility (15) | Accounts-payable flow with approvals, partial/over/duplicate payments and an audit trail. |
| Safety, trust and controls (15) | Own-wallet signing, no allowances, payer attribution, maker-checker, approver-only resolutions, append-only audit, read-only AI. |
| Clear demo (10) | 4:30 script built on live evidence. |
| Documentation (10) | README, decisions D1–D24, final audit, evidence log. |
