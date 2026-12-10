import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { Field } from "@/components/ui";
import { logInAction } from "@/app/actions";
import { sessionUser } from "@/lib/actor-server";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage() {
  const me = await sessionUser();
  if (me) redirect(me.role === "supplier" ? "/portal" : "/dashboard");
  return (
    <AuthShell title="Welcome back" subtitle="Log in to your SettleDesk account."
      footer={<>New to SettleDesk? <Link href="/signup" className="font-medium text-action hover:underline">Create an account</Link></>}>
      <ActionForm action={logInAction} submit="Log in" variant="action" className="grid gap-4">
        <Field label="Email" name="email" type="email" autoComplete="email" required placeholder="you@company.com" />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      </ActionForm>
    </AuthShell>
  );
}
