# Roadmap

**Hard deadline:** challenge submissions close **2026-12-11 08:00 UTC** (DoraHacks).
Priority: a reliable end-to-end verified payment beats feature count.

| Stage | Scope | Status |
|---|---|---|
| 1 | Inspect starter kit, verify network/token, docs, plan | ✅ done |
| 2 | Proof of life: wallet → balances → tUSD8 transfer → independent verification | ✅ done: tx `0x7d87…9704` confirmed (docs/aevum-test.md) |
| 3 | DB schema + migrations, app shell, 8-item navigation, suppliers, invoices | ✅ done |
| 4 | Approval → payment attempt → wallet transfer → verify → reconcile → invoice status | ✅ done on local fork; ⏳ live Aevum run by the builder |
| 5 | Reconciliation rules (all outcomes), exception centre, sync-recovery scanner, UI redesign | ✅ done (local + fork; scanner also run read-only on live Aevum) |
| 6 | AI assistant: read-only tools, provider interface, deterministic fallback | ✅ done (rules engine tested end to end; Claude provider tested with a stubbed client, not yet against the live API) |
| 7 | QA, deploy (Vercel + Supabase), README, demo script, submission | 🟡 README, demo script, deploy guide, Postgres QA done; ⏳ public repo, deploy, live in-app payment (need the builder) |

## Cut order if time runs short (cut last items first)
1. Supporting document uploads on invoices
2. Authentication (single demo operator; documented as a gap)
3. LLM provider (keep the deterministic assistant)
4. Chain scanner for unmatched transfers (keep the hash-based path and seeded unmatched scenario)

## Never cut
Live verified payment, reconciliation engine plus tests, at least 2 exception scenarios, audit trail, honest docs.
