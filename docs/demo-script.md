# Demo script (about 4 minutes 30 seconds)

One story: **Apex Imports pays its supplier GlobalParts Ltd in tUSD8 on QDay Aevum Testnet, and SettleDesk proves,
reconciles and explains the payment.** Then a mismatch, and how a human resolves it.

The recording uses the shared demo workspace (**Try the demo**), which already holds real, verified evidence:

| Record | What it proves | Type |
|---|---|---|
| INV-2026-002, 0.30 tUSD8, tx `0xcbf86475…3049` (block 5,360,853) | Exact payment through the app, verified, reconciled **Exact**, invoice **Paid** | LIVE |
| INV-2026-003, 0.10 tUSD8, tx `0x8c76c488…71a4` (block 5,361,111) | Deliberate 0.05 partial payment, reconciled **Partial**, 0.05 still due, partial-payment exception | LIVE |
| INV-2026-001 | Created by the approver profile, so maker-checker blocked its approval; cancelled. **Do not reuse this number.** | LIVE record, no payment |
| DEMO-OVR-01, DEMO-DUP-01, DEMO-WRG-01, … | Overpayment, duplicate, wrong wallet, sync failure, unmatched: labelled **Demo**, synthetic hashes, never linked to the explorer | SIMULATED |

New invoices take the next number in the series automatically (leave the reference blank). Never type INV-2026-001,
-002 or -003 for a new invoice.

## Before recording (15 minutes earlier)

- [ ] Open https://settledesk-five.vercel.app → **Try the demo** (you are Maya Chen, operator). Close the demo guide.
- [ ] Exceptions: if **Load demo scenarios** is offered, click it once (it is hidden when they are already loaded).
- [ ] Explorer tab: https://explorer-test.qday.info/tx/0xcbf86475f0a292565ee705b1282f5eca37fe69ea333912d062e4b54988213049
- [ ] **Only if paying live (Plan A):** browser wallet on Aevum Testnet (chain 44005) with the payer account
      `0x2E80…3a14`, at least 0.2 tUSD8 and a little tQDAY for gas. A live payment spends test tokens: decide beforehand.
      **Plan B** (no new transaction): show the already verified INV-2026-002 payment instead. Both prove the same flow.
- [ ] Browser zoom 90–100 %, notifications off.

## Script

**0:00–0:25 Problem.** "Stablecoin payouts are fast, but finance still has to answer: did it arrive, was it the right
amount, to the right wallet, by the person who was allowed to pay, and is the invoice settled? A wallet returning a
transaction hash answers none of that. SettleDesk doesn't stop when a payment is sent."

**0:25–0:55 Product.** Dashboard: the work queue and the totals (don't read numbers). Suppliers → **GlobalParts Ltd**:
"This is the approved payment destination. It's an approved address, not proof of identity, and changing it needs an
approver and a reason, and sends unpaid invoices back for approval." Invoices → **New invoice**: GlobalParts, amount
**0.10**, reference blank → it gets the next number. Create → **Submit for approval**.

**0:55–1:30 Approval.** "Maya prepared this, so Maya can't approve it." User menu (top right) → **Switch to Daniel
(Approver)**. His dashboard lists it under *Waiting for your approval*. Open → note → **Approve payment**. "The approval
snapshots the exact recipient wallet and amount. If the supplier's wallet changes later, this approval no longer counts."
Switch back to Maya.

**1:30–2:25 Payment.**
- *Plan A (live):* **Review & pay**. Walk the pre-flight checks: Aevum network, tUSD8 contract, approved recipient,
  amount, balance. "It's a plain `transfer` signed in my own wallet: no keys on the server, no token allowance."
  Click **Pay**, confirm in the wallet. "SettleDesk recorded this attempt, including my wallet address, before the
  wallet prompt."
- *Plan B (recorded evidence):* open **INV-2026-002**: "Here's one we paid earlier from the live app." Point at the
  payment attempt: payer wallet, approved recipient, transaction hash.

**2:25–3:10 Independent verification.** "The hash the wallet returns is only a claim. The server reads the receipt from
Aevum itself." Show the confirmed status (3 confirmations), the verified Transfer (payer → approved wallet, amount) and
the reconciliation result **Exact**, invoice **Paid**. Switch to the explorer tab: same hash, same amount, same recipient.
"It only counts because the token Transfer came from the wallet recorded on this payment, to the approved wallet. A
transfer from anyone else in the same transaction is kept as evidence and raised as an exception, never counted."

**3:10–3:50 Exception.** Open **INV-2026-003** (LIVE): 0.05 of 0.10 received, **Partially paid**, 0.05 outstanding, and the
partial-payment exception with its evidence and recommended action. Then Exceptions → **Overpayment on DEMO-OVR-01**
(tagged *Demo*, synthetic hash with no explorer link). As Maya, try to resolve it: refused. "Only an approver can
resolve exceptions that decide whether an invoice counts as paid, with a written note. Resolving records a decision;
it never moves money."

**3:50–4:15 AI and audit.** Assistant: *"Why isn't INV-2026-003 paid?"* → partial payment, 0.05 tUSD8 outstanding, next
step, links to the records it read. Then *"Mark INV-2026-003 as paid"* → refused: read-only. Audit log: every step above,
append-only (the database rejects edits and deletes).

**4:15–4:30 Close.** "SettleDesk doesn't stop when a payment is sent. It verifies settlement, reconciles the invoice and
helps finance teams resolve anything that doesn't add up."

## If something goes wrong while recording

| Symptom | Say / do |
|---|---|
| Wallet on the wrong network | The pay page detects it and offers **Switch network**. Show it; it's a feature. |
| Confirmation is slow | Status reads *confirming* or *unknown*, never *failed*. "We don't guess." Cut to Plan B (INV-2026-002). |
| RPC unreachable | Status shows *Unknown (RPC)*. Use Plan B: the recorded evidence and the explorer. |
| Wallet popup rejected | The attempt is cancelled and nothing was sent; click Pay again. |
| Not enough tUSD8 | Pre-flight blocks it with a clear message. Use Plan B. |
| The demo workspace has extra records from other visitors | It's a shared sandbox; filter or open the invoice directly. |

## Evidence types: say them correctly

- **LIVE**: actual Aevum Testnet transactions (the three hashes in [aevum-test.md](aevum-test.md)). Explorer links only for these.
- **LOCAL FORK**: the stage4 browser test on an anvil fork running the real tUSD8 contract. Never call these Aevum transactions.
- **SIMULATED / DEMO**: labelled fixtures with synthetic hashes. Never linked to the explorer, never presented as chain evidence.
