"use client";

import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import type { ActionResult } from "@/app/actions";
import { btn } from "./ui";

type Action = (prev: ActionResult, form: FormData) => Promise<ActionResult>;

/**
 * A form bound to a server action. Shows the domain error or success message inline.
 * Submits via onSubmit (not the `action` prop) so React does not clear the user's input when the
 * server rejects it; the form is reset only after a successful action.
 */
export function ActionForm({ action, children, submit, variant = "primary", className = "grid gap-4", hidden }: {
  action: Action;
  children?: ReactNode;
  submit: string;
  variant?: keyof typeof btn;
  className?: string;
  hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  }

  return (
    <form ref={ref} onSubmit={onSubmit} className={className}>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={btn[variant]}>{pending ? "Working…" : submit}</button>
        {!pending && state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        {!pending && state.ok && <p className="text-sm text-emerald-700">{state.ok}</p>}
      </div>
    </form>
  );
}
