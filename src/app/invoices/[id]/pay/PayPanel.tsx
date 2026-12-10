"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BaseError, UserRejectedRequestError, type Hex } from "viem";
import { useAccount, useBalance, useConnect, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { attachTxHashAction, cancelAttemptAction, preparePaymentAction } from "@/app/actions";
import { AEVUM_CHAIN_ID, erc20Abi, links, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import { formatAmount, toBaseUnits } from "@/lib/money";
import { Addr, Badge, btn, Card, inputCls, Money, TxLink } from "@/components/ui";

interface Props {
  invoice: { id: string; reference: string; supplierName: string; supplierCountry: string; status: string; amount: string; settled: string; outstanding: string };
  recipient: string | null;
  approvedRecipient: string | null;
  checks: { payableStatus: boolean; tokenOk: boolean; recipientMatches: boolean; notSettled: boolean };
}

type Phase =
  | { k: "review" }
  | { k: "preparing" }
  | { k: "signing"; attemptId: string }
  | { k: "verifying"; attemptId: string; hash: Hex; status: string; polls: number; note?: string }
  | { k: "done"; attemptId: string; hash: Hex; status: string; outcomes: string[]; explanation: string | null }
  | { k: "error"; message: string };

const TERMINAL = ["confirmed", "reverted", "not_found"];

export function PayPanel(props: Props) {
  // Freeze server facts at page load: pre-flight checks describe the state when the user decided to pay,
  // not the state after the payment (when the invoice is, correctly, no longer payable).
  const [{ invoice, recipient, approvedRecipient, checks }] = useState(props);
  const { address, chainId, isConnected } = useAccount();
  const { connect, connectors, isPending: connecting } = useConnect();
  const { switchChain, isPending: switching, error: switchError } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const onAevum = chainId === AEVUM_CHAIN_ID;

  const gas = useBalance({ address, chainId: AEVUM_CHAIN_ID, query: { enabled: Boolean(address) } });
  const bal = useReadContract({
    address: TUSD8_ADDRESS, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined,
    chainId: AEVUM_CHAIN_ID, query: { enabled: Boolean(address), refetchInterval: 10_000 },
  });

  const [custom, setCustom] = useState(false);
  const [customAmount, setCustomAmount] = useState("");
  const [phase, setPhase] = useState<Phase>({ k: "review" });

  let amount: bigint | null = BigInt(invoice.outstanding);
  let amountError: string | null = null;
  if (custom) {
    try { amount = toBaseUnits(customAmount || "0"); if (amount <= 0n) { amountError = "Enter an amount above zero."; amount = null; } }
    catch (e) { amountError = (e as Error).message; amount = null; }
  }

  const rows: { label: string; ok: boolean | null; detail?: React.ReactNode; action?: React.ReactNode }[] = [
    { label: "Invoice approved and payable", ok: checks.payableStatus, detail: <Badge status={invoice.status} /> },
    { label: "Not already settled", ok: checks.notSettled, detail: <>Outstanding <Money value={invoice.outstanding} /></> },
    { label: "Recipient is the supplier's approved wallet", ok: checks.recipientMatches,
      detail: checks.recipientMatches ? <Addr value={recipient} /> : "Wallet changed since approval; re-approval required" },
    { label: "Token is tUSD8 on Aevum Testnet", ok: checks.tokenOk, detail: <Addr value={TUSD8_ADDRESS} /> },
    { label: "Wallet connected", ok: isConnected, detail: isConnected ? <Addr value={address} /> : null,
      action: !isConnected ? connectors.map((c) => (
        <button key={c.uid} disabled={connecting} onClick={() => connect({ connector: c })} className={btn.secondary}>Connect {c.name}</button>
      )) : null },
    { label: "Wallet on Aevum Testnet (chain 44005)", ok: isConnected ? onAevum : null, detail: isConnected && !onAevum ? `Currently chain ${chainId}` : null,
      action: isConnected && !onAevum ? <button disabled={switching} onClick={() => switchChain({ chainId: AEVUM_CHAIN_ID })} className={btn.secondary}>Switch network</button> : null },
    { label: "Enough tUSD8", ok: bal.data === undefined || amount === null ? null : bal.data >= amount,
      detail: bal.data !== undefined ? <>Balance <Money value={bal.data} /></> : isConnected ? "Reading…" : null },
    { label: "tQDAY for gas", ok: gas.data === undefined ? null : gas.data.value > 0n,
      detail: gas.data ? `${Number(gas.data.formatted).toFixed(4)} tQDAY` : null,
      action: gas.data && gas.data.value === 0n ? <a className="text-sm underline" href={links.faucet} target="_blank">Faucet</a> : null },
  ];
  const ready = rows.every((r) => r.ok === true) && amount !== null;

  async function pay() {
    if (!ready || !address || amount === null) return;
    setPhase({ k: "preparing" });
    const prep = await preparePaymentAction(invoice.id, address, custom ? customAmount : undefined);
    if (!prep.plan) return setPhase({ k: "error", message: prep.error ?? "Could not start payment." });
    const plan = prep.plan;
    setPhase({ k: "signing", attemptId: plan.attemptId });
    let hash: Hex;
    try {
      hash = await writeContractAsync({
        address: plan.token, abi: erc20Abi, functionName: "transfer",
        args: [plan.recipient, BigInt(plan.amount)], chainId: plan.chainId,
      });
    } catch (e) {
      const rejected = e instanceof BaseError && e.walk((x) => x instanceof UserRejectedRequestError);
      const msg = rejected ? "You rejected the request in your wallet. Nothing was sent." : (e instanceof BaseError ? e.shortMessage : (e as Error).message);
      await cancelAttemptAction(plan.attemptId, rejected ? "Rejected in wallet" : `Wallet error: ${msg}`);
      return setPhase({ k: "error", message: rejected ? msg : `${msg} If your wallet shows this payment as sent, SettleDesk will recover it from chain evidence.` });
    }
    // Record the hash. Retry: losing it would leave the payment for chain-scan recovery only.
    let saved = false;
    for (let i = 0; i < 4 && !saved; i++) {
      const r = await attachTxHashAction(plan.attemptId, hash).catch(() => ({ error: "network" }));
      saved = !r.error;
      if (!saved) await new Promise((res) => setTimeout(res, 1000 * (i + 1)));
    }
    setPhase({ k: "verifying", attemptId: plan.attemptId, hash, status: "submitted", polls: 0,
      note: saved ? undefined : "SettleDesk could not record the hash. The chain scanner will reconcile it; keep this hash." });
  }

  // Poll the server's independent verification.
  useEffect(() => {
    if (phase.k !== "verifying") return;
    if (phase.polls > 80) return;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/payments/${phase.attemptId}/verify`, { method: "POST" });
        const j = await r.json();
        if (j.status && TERMINAL.includes(j.status)) {
          setPhase({ k: "done", attemptId: phase.attemptId, hash: phase.hash, status: j.status, outcomes: j.outcomes ?? [], explanation: j.explanation });
          return;
        }
        setPhase({ ...phase, status: j.status ?? phase.status, polls: phase.polls + 1, note: j.explanation ?? phase.note });
      } catch {
        setPhase({ ...phase, polls: phase.polls + 1, note: "Could not reach SettleDesk. Retrying. Status unknown, not failed." });
      }
    }, phase.polls === 0 ? 1500 : 3000);
    return () => clearTimeout(t);
  }, [phase]);

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card title="Payment review" className="lg:col-span-3">
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2.5 text-sm">
          <dt className="text-zinc-500">Supplier</dt><dd className="font-medium">{invoice.supplierName}</dd>
          <dt className="text-zinc-500">Invoice</dt><dd>{invoice.reference} · <Money value={invoice.amount} /> (settled <Money value={invoice.settled} />)</dd>
          <dt className="text-zinc-500">Pay to</dt><dd>{recipient ? <Addr value={recipient} full /> : "—"}</dd>
          <dt className="text-zinc-500">Approved recipient</dt><dd>{approvedRecipient ? <Addr value={approvedRecipient} full /> : "—"}</dd>
          <dt className="text-zinc-500">Token</dt><dd>tUSD8 · <Addr value={TUSD8_ADDRESS} full /></dd>
          <dt className="text-zinc-500">Network</dt><dd>QDay Aevum Testnet (chain {AEVUM_CHAIN_ID})</dd>
          <dt className="text-zinc-500">Method</dt><dd>Direct ERC-20 <code className="text-xs">transfer</code> from your wallet. No token allowance is requested.</dd>
        </dl>

        <div className="mt-6 rounded-md border border-zinc-200 bg-zinc-50 p-4">
          <div className="text-xs uppercase tracking-wide text-zinc-500">Amount to send</div>
          <div className="mt-1 text-2xl font-semibold">{amount !== null ? <Money value={amount} /> : "—"}</div>
          <label className="mt-3 flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} disabled={phase.k !== "review" && phase.k !== "error"} />
            Pay a different amount
          </label>
          {custom && (
            <div className="mt-2 space-y-1.5">
              <input value={customAmount} onChange={(e) => setCustomAmount(e.target.value)} placeholder={formatAmount(invoice.outstanding, 6, { grouping: false })} className={`${inputCls} max-w-48 font-mono`} />
              {amountError && <p className="text-sm text-red-700">{amountError}</p>}
              {amount !== null && amount !== BigInt(invoice.outstanding) && (
                <p className="text-sm text-amber-800">
                  This differs from the <Money value={invoice.outstanding} /> outstanding. SettleDesk will record a
                  {amount < BigInt(invoice.outstanding) ? " partial payment" : "n overpayment"} exception after verification.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {(phase.k === "review" || phase.k === "error") && (
            <button onClick={() => void pay()} disabled={!ready} className={btn.primary}>
              {amount !== null ? <>Pay {formatAmount(amount)} tUSD8</> : "Pay"}
            </button>
          )}
          {phase.k === "preparing" && <span className="text-sm text-zinc-600">Recording payment attempt…</span>}
          {phase.k === "signing" && <span className="text-sm text-zinc-600">Confirm the transfer in your wallet…</span>}
          {!ready && phase.k === "review" && <span className="text-sm text-zinc-500">Resolve the checks on the right to continue.</span>}
        </div>
        {phase.k === "error" && <p role="alert" className="mt-3 text-sm text-red-700">{phase.message}</p>}
        {switchError && <p className="mt-3 text-sm text-red-700">{switchError.message.split("\n")[0]}</p>}

        {(phase.k === "verifying" || phase.k === "done") && (
          <div className="mt-6 rounded-md border border-zinc-200 p-4 text-sm">
            <div className="font-medium">Independent verification</div>
            <p className="mt-1 text-zinc-600">The wallet returned <TxLink hash={phase.hash} />. A transaction hash is not proof of payment; SettleDesk reads the receipt from Aevum.</p>
            <div className="mt-3 flex items-center gap-2">Status: <Badge status={phase.status} />
              {phase.k === "done" && phase.outcomes.map((o) => <Badge key={o} status={o} />)}
              {phase.k === "verifying" && <span className="text-zinc-500">checking…</span>}
            </div>
            {phase.k === "verifying" && phase.note && <p className="mt-2 text-amber-800">{phase.note}</p>}
            {phase.k === "verifying" && phase.polls > 80 && <p className="mt-2 text-amber-800">Still not final. Status is unknown, not failed. Re-check it from the Payments page.</p>}
            {phase.k === "done" && phase.explanation && <p className="mt-2">{phase.explanation}</p>}
            {phase.k === "done" && <Link className={`${btn.secondary} mt-4`} href={`/invoices/${invoice.id}`}>View invoice</Link>}
          </div>
        )}
      </Card>

      <Card title="Pre-flight checks" className="lg:col-span-2">
        <ul className="space-y-3 text-sm">
          {rows.map((r) => (
            <li key={r.label} className="flex items-start gap-2.5">
              <span className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                r.ok === true ? "bg-emerald-100 text-emerald-700" : r.ok === false ? "bg-red-100 text-red-700" : "bg-zinc-100 text-zinc-400"}`}>
                {r.ok === true ? "✓" : r.ok === false ? "✕" : "·"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-zinc-800">{r.label}</div>
                {r.detail && <div className="mt-0.5 text-xs text-zinc-500">{r.detail}</div>}
                {r.action && <div className="mt-1.5 flex flex-wrap gap-2">{r.action}</div>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
