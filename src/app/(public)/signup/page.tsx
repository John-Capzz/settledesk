import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { Field } from "@/components/ui";
import { signUpAction } from "@/app/actions";
import { sessionUser } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { inviteInfo } from "@/features/auth/service";
import { ROLE_TITLE } from "@/lib/actor";

export const metadata: Metadata = { title: "Sign up" };

const ROLES = [
  { value: "operator", title: "Finance operator", body: "Registers suppliers, prepares invoices and pays approved ones from a wallet." },
  { value: "approver", title: "Finance approver", body: "Reviews invoices someone else prepared and approves them for payment." },
];

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const me = await sessionUser();
  if (me) redirect(me.role === "supplier" ? "/portal" : "/dashboard");
  const { invite } = await searchParams;
  const info = invite ? await inviteInfo(await db(), invite) : null;
  const supplier = info?.kind === "supplier" ? info.supplierName : null;
  const team = info?.kind === "team" ? info : null;

  return (
    <AuthShell
      title={supplier ? `Join as ${supplier}` : team ? `Join ${team.workspaceName}` : "Create your account"}
      subtitle={supplier ? "You were invited to view your invoices and the payments you've received. The supplier view is read-only."
        : team ? `You were invited as ${ROLE_TITLE[team.role as "operator" | "approver"]}. You'll share this team's suppliers, invoices and payments.`
        : invite ? <span className="text-neg">This invite link is invalid, used or expired. You can still create your own workspace.</span>
        : "Free on QDay Aevum Testnet. You get your own private workspace, starting empty."}
      footer={<>Already have an account? <Link href="/login" className="font-medium text-action hover:underline">Log in</Link></>}>
      <ActionForm action={signUpAction} submit="Create account" variant="action" className="grid gap-4" hidden={info && invite ? { invite } : undefined}>
        <Field label="Full name" name="name" autoComplete="name" required placeholder="Alex Morgan" />
        <Field label="Work email" name="email" type="email" autoComplete="email" required placeholder="you@company.com" />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
        {!info && (
          <Field label="Company name" name="company" autoComplete="organization" placeholder="Apex Imports" hint="Optional. Names your workspace; invite teammates into it later." />
        )}
        {!info && (
          <fieldset className="grid gap-2">
            <legend className="mb-1.5 text-sm font-medium text-text">Your role</legend>
            {ROLES.map((r, i) => (
              <label key={r.value} className="flex cursor-pointer gap-3 rounded-2xl bg-white p-3.5 ring-1 ring-inset ring-black/10 transition-all hover:ring-action/40 has-[:checked]:bg-action-tint has-[:checked]:ring-2 has-[:checked]:ring-action">
                <input type="radio" name="role" value={r.value} defaultChecked={i === 0} className="mt-1 accent-[#0666eb]" />
                <span><span className="block text-[14px] font-semibold text-ink">{r.title}</span><span className="block text-[13px] text-muted">{r.body}</span></span>
              </label>
            ))}
            <p className="text-[12px] text-faint">Suppliers join through an invite link from the company that pays them.</p>
          </fieldset>
        )}
      </ActionForm>
    </AuthShell>
  );
}
