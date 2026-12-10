import Link from "next/link";
import type { ReactNode } from "react";
import { links } from "@/lib/chain/aevum";
import { formatAmount } from "@/lib/money";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, actions, className = "" }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-zinc-200 bg-white ${className}`}>
      {title && (
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-zinc-800">{title}</h2>
          {actions}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default" }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "warn" | "bad" | "good" }) {
  const color = { default: "text-zinc-900", warn: "text-amber-700", bad: "text-red-700", good: "text-emerald-700" }[tone];
  return (
    <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  gray: "bg-zinc-100 text-zinc-700 ring-zinc-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  red: "bg-red-50 text-red-800 ring-red-200",
  violet: "bg-violet-50 text-violet-800 ring-violet-200",
};

const STATUS_TONE: Record<string, keyof typeof TONES> = {
  // invoices
  draft: "gray", awaiting_approval: "amber", approved: "blue", awaiting_payment: "blue",
  partially_paid: "amber", paid: "green", exception: "red", cancelled: "gray",
  // suppliers / wallets
  active: "green", suspended: "amber", archived: "gray", revoked: "gray",
  // payments
  initiated: "gray", submitted: "blue", confirming: "blue", confirmed: "green", reverted: "red",
  not_found: "amber", sync_recovered: "violet", pending: "blue", rpc_error: "amber",
  // reconciliation
  exact: "green", partial: "amber", overpayment: "red", duplicate: "red", wrong_recipient: "red",
  wrong_token: "red", unmatched: "amber",
  // exceptions
  open: "red", investigating: "amber", awaiting_action: "amber", resolved: "green", closed: "gray",
  low: "gray", medium: "amber", high: "red", critical: "red",
};

export function humanize(s: string) {
  return s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function Badge({ status, label }: { status: string; label?: string }) {
  const tone = TONES[STATUS_TONE[status] ?? "gray"];
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tone}`}>
      {label ?? humanize(status)}
    </span>
  );
}

export function DemoTag() {
  return <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700" title="Demonstration data, not live chain evidence">Demo</span>;
}

export function Money({ value, unit = true, className = "" }: { value: string | bigint; unit?: boolean; className?: string }) {
  return (
    <span className={`tabular-nums ${className}`}>
      {formatAmount(value)}{unit && <span className="ml-1 text-xs text-zinc-500">tUSD8</span>}
    </span>
  );
}

export function Addr({ value, full = false }: { value: string | null | undefined; full?: boolean }) {
  if (!value) return <span className="text-zinc-400">—</span>;
  const short = full ? value : `${value.slice(0, 6)}…${value.slice(-4)}`;
  return (
    <a href={links.address(value)} target="_blank" rel="noreferrer" title={value} className="whitespace-nowrap font-mono text-[13px] text-zinc-700 underline decoration-zinc-300 underline-offset-2 hover:decoration-zinc-600">
      {short}
    </a>
  );
}

export function TxLink({ hash, full = false }: { hash: string | null | undefined; full?: boolean }) {
  if (!hash) return <span className="text-zinc-400">—</span>;
  return (
    <a href={links.tx(hash)} target="_blank" rel="noreferrer" title={hash} className="whitespace-nowrap font-mono text-[13px] text-zinc-700 underline decoration-zinc-300 underline-offset-2 hover:decoration-zinc-600">
      {full ? hash : `${hash.slice(0, 10)}…${hash.slice(-6)}`}
    </a>
  );
}

export function DateTime({ value, dateOnly = false }: { value: string | Date | null | undefined; dateOnly?: boolean }) {
  if (!value) return <span className="text-zinc-400">—</span>;
  const d = typeof value === "string" ? new Date(value) : value;
  const s = dateOnly
    ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
    : d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
  return <time dateTime={d.toISOString()} className="tabular-nums">{s}</time>;
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: ReactNode }) {
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs font-medium uppercase tracking-wide text-zinc-500">
            {head.map((h, i) => <th key={i} className="px-3 py-2 font-medium first:pl-0 last:pr-0">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">{children}</tbody>
      </table>
      {rows.length === 0 && <div className="py-8 text-center text-sm text-zinc-500">{empty ?? "Nothing here yet."}</div>}
    </div>
  );
}

export function Td({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <td className={`px-3 py-2.5 align-top first:pl-0 last:pr-0 ${className}`}>{children}</td>;
}

export const btn = {
  primary: "inline-flex items-center rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50",
  secondary: "inline-flex items-center rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50",
  danger: "inline-flex items-center rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50",
};

export function ButtonLink({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: keyof typeof btn }) {
  return <Link href={href} className={btn[variant]}>{children}</Link>;
}

export const inputCls = "w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm shadow-xs focus:border-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-200";

export function Field({ label, name, hint, children, ...rest }: { label: string; name?: string; hint?: ReactNode; children?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium text-zinc-700">{label}</span>
      {children ?? <input name={name} className={inputCls} {...rest} />}
      {hint && <span className="text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

export function KV({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(120px,max-content)_1fr] gap-x-6 gap-y-2 text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-zinc-500">{k}</dt>
          <dd className="text-zinc-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
