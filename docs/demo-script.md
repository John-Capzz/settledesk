# Demo script (about 6 minutes)

Scenario: **Apex Imports pays GlobalParts Ltd invoice INV-2026-001** in tUSD8 on QDay Aevum Testnet, and SettleDesk
proves, reconciles and explains the payment. Then a mismatch, and how it's handled.

## Before you go live (15 minutes earlier)

- [ ] Wallet (MetaMask or similar) on **Aevum Testnet** (chain 44005), holding **≥ 3 tUSD8** and a little tQDAY for gas
      (faucet: https://faucet.qday.info/en or Discord `/faucet`).
- [ ] Note the **supplier wallet** you will register for GlobalParts: an address you control (a second account is ideal),
      so you can show the received balance. Copy it to the clipboard.
- [ ] Open the deployed app (or `npm run dev`). Make sure **GlobalParts Ltd and INV-2026-001 do not exist yet**
      (use a fresh database, or rename the invoice reference, e.g. INV-2026-002).
- [ ] Exceptions → **Load demo scenarios** once, so the exception centre has every type to show.
- [ ] Open https://explorer-test.qday.info in a second tab.
- [ ] On the landing page click **Try the demo** (signs in as **Maya Chen · Operator**). To show sign-up instead, create
      two accounts beforehand (one operator, one approver) in separate browser profiles.

## Live

**0:00 Problem (20 s).** "Stablecoin payouts are fast, but finance still asks: did it arrive, was it the right amount to
the right wallet, is the invoice settled, who approved it? A wallet saying *sent* isn't an answer. SettleDesk only trusts
what the chain confirms."

**0:20 Overview (20 s).** Point at the Demo guide card (or, in your own account, the Getting started checklist): "the app tells you the next step." Totals are queries over
records; demo data is tagged *Demo*.

**0:40 Supplier + approved wallet (40 s).** Suppliers → Add supplier: *GlobalParts Ltd*, paste the supplier wallet.
"This is the approved destination. Changing it later needs an approver and a reason, and forces re-approval of unpaid
invoices."

**1:20 Invoice (30 s).** Invoices → New: GlobalParts, **INV-2026-001**, amount **2.50**, description *Machine parts, PO-778*.
Create, then **Submit for approval**. "Maya created it, so Maya can't approve it."

**1:50 Maker-checker (30 s).** User menu (top right) → **Switch to Daniel (Approver)**. His dashboard lists the invoice under
*Waiting for your approval*. Open it → **Approve payment** with a note. "The approval snapshots the recipient and amount."
Switch back to Maya from the same menu.

**2:20 Pay (60 s).** **Review & pay**. Walk the pre-flight list (network, token, approved recipient, amount, balance).
Click **Pay 2.50 tUSD8**, confirm in the wallet. "The app recorded the attempt before the wallet prompt; my key never
leaves my wallet; it's a plain tUSD8 transfer, no allowance."
While it confirms: "the hash the wallet returned is a claim. Now the server reads the receipt from Aevum itself."

**3:20 Verified and reconciled (40 s).** The panel shows confirmed after 3 confirmations, reconciled **exact**, invoice
**Paid**. Open the tx in the explorer tab: same amount, same recipient. Show the invoice stepper all green and
Reconciliation listing the result with the block number.

**4:00 Something goes wrong (60 s).** Exceptions: show the list (Demo-tagged). Open the **overpayment**: evidence,
recommended action. As Maya, try **Resolve**: refused, "only an approver can resolve exceptions that affect whether an
invoice counts as paid". Mention: duplicate, wrong recipient (sent to a revoked wallet), sync failure recovered by the
scanner, unmatched money from an unknown payer. "Resolving records a decision; it never moves money."

**5:00 Ask SettleDesk (40 s).** Assistant: *"Why isn't DEMO-PART-01 reconciled?"* → partial, 1.20 outstanding, next step,
links. Then *"Mark DEMO-OVR-01 as paid"* → refused: read-only. Paste the INV-2026-001 transaction hash → confirmed on Aevum.

**5:40 Close (20 s).** Audit trail: every step, append-only (the database rejects edits). "Approve, pay from your own
wallet, independently verified, reconciled, explained."

## If something goes wrong on stage

| Symptom | Say / do |
|---|---|
| Wallet on the wrong network | The pay page detects it and offers **Switch network**. That's a feature; show it. |
| Confirmation is slow | The status reads *confirming*/*unknown*, never *failed*. "This is the point: we don't guess." Use Re-check on Payments. |
| RPC unreachable | Status shows *Unknown (RPC)*. Show the evidence of an earlier payment instead (invoice page, explorer link). |
| Wallet popup rejected by accident | The attempt is cancelled and nothing was sent; click Pay again. |
| Not enough tUSD8 | Pre-flight blocks the payment with a clear message. Pay a smaller custom amount: that becomes a **partial** payment, which demonstrates reconciliation too. |
