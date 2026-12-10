"use client";

import { useRef } from "react";
import { setActor } from "@/app/actions";
import type { Actor } from "@/lib/actor";

/** Demo identity switcher (NOT authentication). Switches on change. */
export function ActorSwitcher({ actors, current }: { actors: Actor[]; current: Actor }) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={setActor} className="relative" title="Demo identity switcher. This is not authentication.">
      <label htmlFor="actorId" className="sr-only">Acting as</label>
      <select id="actorId" name="actorId" defaultValue={current.id} onChange={() => form.current?.requestSubmit()}
        className="max-w-56 cursor-pointer appearance-none truncate rounded-full bg-white py-1.5 pl-3 pr-7 text-[13px] font-medium text-ink outline-none ring-1 ring-white/20">
        {actors.map((a) => <option key={a.id} value={a.id}>{a.label.replace(/ \(.*\)/, "")} · {a.role === "approver" ? "Approver" : "Operator"}</option>)}
      </select>
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted">▼</span>
      <noscript><button className="ml-2 text-xs text-white underline">Switch</button></noscript>
    </form>
  );
}
