"use client";

import { startTransition, useActionState, useState } from "react";
import { createTeamInviteAction } from "@/app/actions";
import { btn, inputCls } from "./ui";

/** Creates a one-time invite link that adds a teammate to the current workspace with the chosen role. */
export function InviteTeammate({ canInviteApprover = true }: { canInviteApprover?: boolean }) {
  const [state, act, pending] = useActionState(createTeamInviteAction, {});
  const [role, setRole] = useState<"approver" | "operator">(canInviteApprover ? "approver" : "operator");
  const [copied, setCopied] = useState(false);
  const url = state.link && typeof window !== "undefined" ? `${window.location.origin}${state.link}` : state.link;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1.5 text-sm font-medium text-text">
          Their role
          <select value={role} onChange={(e) => setRole(e.target.value as "approver" | "operator")} className={`${inputCls} w-56`} name="role">
            {canInviteApprover && <option value="approver">Finance approver</option>}
            <option value="operator">Finance operator</option>
          </select>
        </label>
        <button type="button" disabled={pending} className={btn.primary}
          onClick={() => { setCopied(false); const f = new FormData(); f.set("role", role); startTransition(() => act(f)); }}>
          {pending ? "Creating…" : state.link ? "Create another link" : "Create invite link"}
        </button>
      </div>
      {state.error && <p role="alert" className="text-sm text-neg">{state.error}</p>}
      {url && (
        <div className="grid gap-2">
          <p className="text-sm text-pos">{state.ok}</p>
          <div className="flex gap-2">
            <input readOnly value={url} className={`${inputCls} font-mono text-[12px]`} onFocus={(e) => e.currentTarget.select()} aria-label="Teammate invite link" />
            <button type="button" className={btn.primary} onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
          <p className="text-xs text-muted">Send it to your teammate privately. It works once and expires in 14 days.</p>
        </div>
      )}
    </div>
  );
}
