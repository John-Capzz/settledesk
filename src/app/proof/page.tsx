"use client";

/**
 * Stage 2 proof of life: connect wallet -> check network -> read balances -> send a small tUSD8
 * transfer -> verify it independently on the server. No database, no business logic.
 */
import { useEffect, useState } from "react";
import { isAddress, type Address, type Hex } from "viem";
import { useAccount, useBalance, useConnect, useDisconnect, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { AEVUM_CHAIN_ID, erc20Abi, links, TUSD8_ADDRESS } from "@/lib/chain/aevum";
import type { TxEvidence } from "@/lib/chain/verify";
import { formatAmount, toBaseUnits } from "@/lib/money";

export default function ProofPage() {
  const { address, chainId, isConnected } = useAccount();
  const { connect, connectors, error: connectError, isPending: connecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, error: switchError, isPending: switching } = useSwitchChain();
  const onAevum = chainId === AEVUM_CHAIN_ID;

  const gas = useBalance({ address, chainId: AEVUM_CHAIN_ID, query: { enabled: Boolean(address) } });
  const tusd8 = useReadContract({
    address: TUSD8_ADDRESS, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined,
    chainId: AEVUM_CHAIN_ID, query: { enabled: Boolean(address) },
  });

  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("0.01");
  const [formError, setFormError] = useState<string | null>(null);
  const { writeContractAsync, isPending: signing, error: writeError } = useWriteContract();
  const [hash, setHash] = useState<Hex | null>(null);
  const [evidence, setEvidence] = useState<TxEvidence | null>(null);
  const [polls, setPolls] = useState(0);

  async function send() {
    setFormError(null);
    if (!isAddress(to)) return setFormError("Recipient is not a valid address.");
    let value: bigint;
    try { value = toBaseUnits(amount); } catch (e) { return setFormError((e as Error).message); }
    if (value <= 0n) return setFormError("Amount must be greater than zero.");
    if (tusd8.data !== undefined && value > tusd8.data) return setFormError("Amount exceeds your tUSD8 balance.");
    if (!onAevum) return setFormError("Switch your wallet to Aevum Testnet first.");
    const h = await writeContractAsync({
      address: TUSD8_ADDRESS, abi: erc20Abi, functionName: "transfer", args: [to as Address, value], chainId: AEVUM_CHAIN_ID,
    });
    setHash(h); setEvidence(null); setPolls(0);
  }

  // Poll the server's independent verification. A timeout here means "unknown", never "failed".
  useEffect(() => {
    if (!hash) return;
    if (evidence && ["confirmed", "reverted"].includes(evidence.status)) return;
    if (polls > 60) return;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/verify?hash=${hash}`);
        setEvidence(await r.json());
      } catch { /* keep polling */ }
      setPolls((p) => p + 1);
    }, polls === 0 ? 1500 : 3000);
    return () => clearTimeout(t);
  }, [hash, evidence, polls]);

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <header>
        <h1 className="text-2xl font-semibold">Aevum proof of life</h1>
        <p className="text-sm text-zinc-600">Testnet only. Sends tUSD8 on QDay Aevum Testnet (chain {AEVUM_CHAIN_ID}). No real money moves.</p>
      </header>

      <section className="rounded-lg border border-zinc-200 bg-white p-5">
        <h2 className="font-medium">1. Wallet</h2>
        {!isConnected ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {connectors.map((c) => (
              <button key={c.uid} onClick={() => connect({ connector: c })} disabled={connecting}
                className="rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50">
                Connect {c.name}
              </button>
            ))}
            {connectError && <p className="text-sm text-red-700">{connectError.message}</p>}
          </div>
        ) : (
          <div className="mt-3 space-y-1 text-sm">
            <p>Address: <span className="font-mono">{address}</span></p>
            <p>Network: {onAevum ? <b className="text-emerald-700">Aevum Testnet ✓</b> : <b className="text-amber-700">Wrong network (chain {chainId})</b>}</p>
            {!onAevum && (
              <button onClick={() => switchChain({ chainId: AEVUM_CHAIN_ID })} disabled={switching}
                className="rounded-md border px-3 py-1.5">Switch to Aevum Testnet</button>
            )}
            {switchError && <p className="text-red-700">{switchError.message.split("\n")[0]}</p>}
            <p>tQDAY (gas): {gas.data ? gas.data.formatted : gas.isLoading ? "…" : "unavailable"}</p>
            <p>tUSD8: {tusd8.data !== undefined ? formatAmount(tusd8.data) : tusd8.isLoading ? "…" : "unavailable"}</p>
            <button onClick={() => disconnect()} className="text-xs text-zinc-500 underline">Disconnect</button>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-5">
        <h2 className="font-medium">2. Send a small tUSD8 transfer</h2>
        <div className="mt-3 grid gap-3 text-sm">
          <label className="grid gap-1">Recipient
            <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" className="rounded border px-2 py-1.5 font-mono" />
          </label>
          <label className="grid gap-1">Amount (tUSD8)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} className="rounded border px-2 py-1.5 font-mono" />
          </label>
          <button onClick={() => void send().catch(() => {})} disabled={!isConnected || signing}
            className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-white disabled:opacity-50">
            {signing ? "Confirm in your wallet…" : "Send tUSD8"}
          </button>
          {formError && <p className="text-red-700">{formError}</p>}
          {writeError && <p className="text-red-700">{writeError.message.split("\n")[0]}</p>}
        </div>
      </section>

      {hash && (
        <section className="rounded-lg border border-zinc-200 bg-white p-5 text-sm">
          <h2 className="font-medium">3. Independent verification</h2>
          <p className="mt-2">Wallet returned hash: <a className="font-mono underline" href={links.tx(hash)} target="_blank">{hash}</a></p>
          <p className="text-zinc-500">A hash is not proof of payment. The server reads the receipt from the Aevum RPC.</p>
          <p className="mt-2">Status: <b>{evidence?.status ?? "checking…"}</b>{evidence?.confirmations && ` (${evidence.confirmations} confirmations)`}</p>
          {polls > 60 && !evidence?.status.match(/confirmed|reverted/) && (
            <p className="text-amber-700">Still unconfirmed after ~3 minutes. Status is UNKNOWN, not failed. Check the explorer.</p>
          )}
          {evidence && <pre className="mt-3 overflow-x-auto rounded bg-zinc-50 p-3 text-xs">{JSON.stringify(evidence, null, 2)}</pre>}
        </section>
      )}
    </main>
  );
}
