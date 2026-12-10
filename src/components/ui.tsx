import Link from "next/link";
import type { ReactNode } from "react";
import { links } from "@/lib/chain/aevum";
import { formatAmount } from "@/lib/money";

/* ── Page structure ─────────────────────────────────────────────────────── */

export function Eyebrow({ children, tone = "action" }: { children: ReactNode; tone?: "action" | "light" }) {
  return (
    <div className={`flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-[0.1em] ${tone === "light" ? "text-white/70" : "text-muted"}`}>
      <span className={`size-1.5 rounded-full ${tone === "light" ? "bg-[#5b9bff]" : "bg-action"}`} />
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-3xl">
        {eyebrow && <div className="mb-2.5"><Eyebrow>{eyebrow}</Eyebrow></div>}
        <h1 className="font-display text-[34px] font-medium leading-[1.1] tracking-[-0.025em] text-text">{title}</h1>
        {subtitle && <div className="mt-2 text-[15px] leading-relaxed text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Plain-language "what is this / what to do" note. */
export function Help({ children, title = "How this works" }: { children: ReactNode; title?: string }) {
  return (
    <details className="group mb-6 rounded-2xl bg-action-tint/60 px-5 py-3 text-sm text-[#0b3f91] ring-1 ring-inset ring-action/15">
      <summary className="cursor-pointer list-none font-medium marker:hidden">
        <span className="mr-2 inline-grid size-5 place-items-center rounded-full bg-action text-[11px] font-bold text-white">?</span>
        {title}<span className="ml-1 text-action/70 group-open:hidden"> (show)</span>
      </summary>
      <div className="mt-2 space-y-1.5 leading-relaxed text-[#0b3f91]/90">{children}</div>
    </details>
  );
}

export function Card({ title, description, children, actions, className = "", padded = true }: {
  title?: ReactNode; description?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; padded?: boolean;
}) {
  return (
    <section className={`rounded-2xl bg-white shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-inset ring-black/[0.06] ${className}`}>
      {title && (
        <div className="flex items-start justify-between gap-3 px-6 pt-5">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-text">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={padded ? "px-6 pb-6 pt-4" : ""}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default" }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "warn" | "bad" | "good" }) {
  const color = { default: "text-text", warn: "text-warn", bad: "text-neg", good: "text-pos" }[tone];
  return (
    <div className="rounded-2xl bg-white px-5 py-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)] ring-1 ring-inset ring-black/[0.06]">
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</div>
      <div className={`mt-1.5 font-display text-[28px] font-medium leading-none tracking-[-0.02em] tabular-nums ${color}`}>{value}</div>
      {hint && <div className="mt-2 text-[12.5px] text-muted">{hint}</div>}
    </div>
  );
}

/* ── Status ─────────────────────────────────────────────────────────────── */

const TONES = {
  gray: "bg-line text-muted",
  blue: "bg-action-tint text-action",
  amber: "bg-warn-tint text-warn",
  green: "bg-pos-tint text-pos",
  red: "bg-neg-tint text-neg",
  violet: "bg-violet-tint text-violet",
} as const;

const STATUS_TONE: Record<string, keyof typeof TONES> = {
  draft: "gray", awaiting_approval: "amber", approved: "blue", awaiting_payment: "blue",
  partially_paid: "amber", paid: "green", exception: "red", cancelled: "gray",
  active: "green", suspended: "amber", archived: "gray", revoked: "gray",
  initiated: "gray", submitted: "blue", confirming: "blue", confirmed: "green", reverted: "red",
  not_found: "amber", sync_recovered: "violet", pending: "blue", rpc_error: "amber",
  exact: "green", partial: "amber", overpayment: "red", duplicate: "red", wrong_recipient: "red",
  wrong_token: "red", unmatched: "amber",
  open: "red", investigating: "amber", awaiting_action: "amber", resolved: "green", closed: "gray",
  low: "gray", medium: "amber", high: "red", critical: "red",
  partial_payment: "amber", duplicate_payment: "red", unmatched_transfer: "amber", failed_transaction: "red",
  missing_confirmation: "amber", application_sync_failure: "violet",
};

/** Human label for every status used in the app. */
const LABELS: Record<string, string> = {
  awaiting_approval: "Awaiting approval", awaiting_payment: "Verifying payment", partially_paid: "Partially paid",
  not_found: "Not found yet", sync_recovered: "Recovered from chain", rpc_error: "Unknown (RPC)",
  wrong_recipient: "Wrong recipient", wrong_token: "Wrong token", awaiting_action: "Awaiting action",
  partial_payment: "Partial payment", duplicate_payment: "Duplicate payment", unmatched_transfer: "Unmatched transfer",
  failed_transaction: "Failed transaction", missing_confirmation: "Missing confirmation", application_sync_failure: "Sync failure",
};

export function humanize(s: string) {
  return LABELS[s] ?? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function Badge({ status, label }: { status: string; label?: string }) {
  const tone = TONES[STATUS_TONE[status] ?? "gray"];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium ${tone}`}>
      <span className="size-1.5 rounded-full bg-current opacity-80" />
      {label ?? humanize(status)}
    </span>
  );
}

export function DemoTag() {
  return <span className="ml-1.5 inline-flex rounded-full bg-violet-tint px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-violet" title="Demonstration data, not live chain evidence">Demo</span>;
}

/* ── Values ─────────────────────────────────────────────────────────────── */

export function Money({ value, unit = true, className = "" }: { value: string | bigint; unit?: boolean; className?: string }) {
  return (
    <span className={`whitespace-nowrap tabular-nums ${className}`}>
      {formatAmount(value)}{unit && <span className="ml-1 text-[0.8em] font-normal text-faint">tUSD8</span>}
    </span>
  );
}

const linkCls = "whitespace-nowrap font-mono text-[12.5px] text-text/80 underline decoration-black/15 underline-offset-[3px] hover:decoration-action hover:text-action";

/** `demo`: synthetic demo/fixture value. Shown as plain text, never linked to the explorer as if it were chain evidence. */
function DemoValue({ text, title }: { text: string; title: string }) {
  return <span title={`${title} (synthetic demo value, not on Aevum)`} className="whitespace-nowrap font-mono text-[12.5px] text-muted">{text}</span>;
}

export function Addr({ value, full = false, demo = false }: { value: string | null | undefined; full?: boolean; demo?: boolean }) {
  if (!value) return <span className="text-faint">—</span>;
  if (demo) return <DemoValue title={value} text={full ? value : `${value.slice(0, 6)}…${value.slice(-4)}`} />;
  return <a href={links.address(value)} target="_blank" rel="noreferrer" title={`${value} (open in Aevum explorer)`} className={linkCls}>{full ? value : `${value.slice(0, 6)}…${value.slice(-4)}`}</a>;
}

export function TxLink({ hash, full = false, demo = false }: { hash: string | null | undefined; full?: boolean; demo?: boolean }) {
  if (!hash) return <span className="text-faint">—</span>;
  if (demo) return <DemoValue title={hash} text={full ? hash : `${hash.slice(0, 10)}…${hash.slice(-6)}`} />;
  return <a href={links.tx(hash)} target="_blank" rel="noreferrer" title={`${hash} (open in Aevum explorer)`} className={linkCls}>{full ? hash : `${hash.slice(0, 10)}…${hash.slice(-6)}`}</a>;
}

export function DateTime({ value, dateOnly = false }: { value: string | Date | null | undefined; dateOnly?: boolean }) {
  if (!value) return <span className="text-faint">—</span>;
  const d = typeof value === "string" ? new Date(value) : value;
  const s = dateOnly
    ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
    : d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
  return <time dateTime={d.toISOString()} className="whitespace-nowrap tabular-nums">{s}</time>;
}

/* ── Tables ─────────────────────────────────────────────────────────────── */

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: ReactNode }) {
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <div className="-mx-6 overflow-x-auto px-6">
      <table className="w-full text-[13.5px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {head.map((h, i) => <th key={i} className="px-3 py-2.5 font-semibold first:pl-0 last:pr-0">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
      {rows.length === 0 && <div className="py-10 text-center text-sm text-muted">{empty ?? "Nothing here yet."}</div>}
    </div>
  );
}

export function Td({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <td className={`px-3 py-3 align-top first:pl-0 last:pr-0 ${className}`}>{children}</td>;
}

/* ── Controls ───────────────────────────────────────────────────────────── */

// Hover: a slight colour shift toward the brand blue plus a 1px lift; press settles it back.
const base = "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-2 text-[13.5px] font-medium transition-all duration-150 ease-out hover:-translate-y-px active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/60 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45";
export const btn = {
  primary: `${base} bg-ink text-white hover:bg-[#1e3a6e] hover:shadow-[0_6px_18px_rgb(7_21_56/0.28)]`,
  action: `${base} bg-action text-white shadow-[0_4px_14px_rgb(6_102_235/0.3)] hover:bg-[#2b7bff] hover:shadow-[0_8px_22px_rgb(6_102_235/0.45)]`,
  secondary: `${base} bg-black/[0.05] text-text ring-1 ring-inset ring-black/[0.06] hover:bg-action-tint hover:text-action hover:ring-action/25`,
  danger: `${base} bg-neg-tint text-neg ring-1 ring-inset ring-neg/15 hover:bg-[#fbdcdc] hover:ring-neg/30`,
  /** On dark backgrounds. */
  light: `${base} bg-white text-ink hover:bg-[#e6f0fd] hover:shadow-[0_0_0_3px_rgb(255_255_255/0.2)]`,
  ghostLight: `${base} text-white ring-1 ring-inset ring-white/30 hover:bg-white/12 hover:ring-white/55`,
};

export function ButtonLink({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: keyof typeof btn }) {
  return <Link href={href} className={btn[variant]}>{children}</Link>;
}

export const inputCls = "w-full rounded-xl bg-white px-3 py-2 text-sm text-text ring-1 ring-inset ring-black/10 placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-action/60";

export function Field({ label, name, hint, children, ...rest }: { label: string; name?: string; hint?: ReactNode; children?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium text-text">{label}</span>
      {children ?? <input name={name} className={inputCls} {...rest} />}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(130px,max-content)_1fr] gap-x-6 gap-y-2.5 text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 text-text">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ── Progress ───────────────────────────────────────────────────────────── */

export type StepState = "done" | "current" | "todo" | "attention" | "skipped";

/** Horizontal lifecycle stepper. */
export function Stepper({ steps }: { steps: { label: string; hint?: ReactNode; state: StepState }[] }) {
  return (
    <ol className="grid gap-3 sm:grid-flow-col sm:auto-cols-fr">
      {steps.map((s, i) => {
        const dot = {
          done: "bg-pos text-white", current: "bg-action text-white ring-4 ring-action/20", todo: "bg-line text-faint",
          attention: "bg-neg text-white ring-4 ring-neg/15", skipped: "bg-line text-faint",
        }[s.state];
        return (
          <li key={s.label} className="relative flex gap-3 sm:block">
            {i > 0 && <span className={`absolute left-[-50%] right-[50%] top-[13px] hidden h-0.5 sm:block ${s.state === "todo" || s.state === "skipped" ? "bg-line" : "bg-pos/50"}`} style={{ left: "calc(-50% + 18px)", right: "calc(50% + 18px)" }} />}
            <span className={`relative z-10 grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold sm:mx-auto ${dot}`}>
              {s.state === "done" ? "✓" : s.state === "attention" ? "!" : i + 1}
            </span>
            <div className="sm:mt-2 sm:text-center">
              <div className={`text-[13px] font-medium ${s.state === "todo" || s.state === "skipped" ? "text-faint" : "text-text"}`}>{s.label}</div>
              {s.hint && <div className="mt-0.5 text-[12px] text-muted">{s.hint}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
