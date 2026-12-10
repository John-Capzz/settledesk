"use client";

import { startTransition, useActionState, useState } from "react";
import { createSupplierInviteAction } from "@/app/actions";
import { btn, inputCls } from "./ui";

/** Creates a one-time supplier portal invite link and shows it once, with a copy button. */
export function InviteSupplier({ supplierId }: { supplierId: string }) {
  const [state, act, pending] = useActionState(createSupplierInviteAction, {});
  const [copied, setCopied] = useState(false);
  const url = state.link && typeof window !== "undefined" ? `${window.location.origin}${state.link}` : state.link;
  return (
    <div className="grid gap-3">
      <button type="button" disabled={pending} className={`${btn.secondary} justify-self-start`}
        onClick={() => { setCopied(false); const f = new FormData(); f.set("supplierId", supplierId); startTransition(() => act(f)); }}>
        {pending ? "Creating…" : state.link ? "Create another link" : "Create invite link"}
      </button>
      {state.error && <p role="alert" className="text-sm text-neg">{state.error}</p>}
      {url && (
        <div className="grid gap-2">
          <p className="text-sm text-pos">{state.ok}</p>
          <div className="flex gap-2">
            <input readOnly value={url} className={`${inputCls} font-mono text-[12px]`} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
            <button type="button" className={btn.primary} onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
          <p className="text-xs text-muted">Send it to the supplier&apos;s contact privately. It works once and expires in 14 days.</p>
        </div>
      )}
    </div>
  );
}
