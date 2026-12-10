import type { ReactNode } from "react";
import { AppHeader } from "@/components/AppHeader";
import { Tour } from "@/components/Tour";
import { BackButton } from "@/components/BackButton";
import { ROLE_TITLE } from "@/lib/actor";
import { payerActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";

export default async function PayerLayout({ children }: { children: ReactNode }) {
  const actor = await payerActor();
  const [counts] = await (await db()).query<{ open: number }>(
    `select count(*)::int as open from exceptions where workspace_id = $1 and status in ('open','investigating','awaiting_action')`, [actor.workspaceId]);
  return (
    <>
      <AppHeader openExceptions={counts?.open ?? 0}
        user={{ name: actor.name ?? actor.label, role: actor.role, roleTitle: ROLE_TITLE[actor.role], email: actor.email, isDemo: actor.isDemo }} />
      <main className="mx-auto max-w-[1360px] px-4 pb-16 pt-6 sm:px-6"><BackButton />{children}</main>
      <footer className="mx-auto max-w-[1360px] px-6 pb-8 text-xs text-faint">
        SettleDesk · Testnet demonstration on QDay Aevum (chain 44005) with tUSD8 test tokens. No real funds move and no fiat settlement occurs.
      </footer>
      {/* Demo profiles are shared, so their tour starts only on request; real accounts get it once automatically. */}
      <Tour userId={actor.id} role={actor.role} name={actor.name ?? actor.label} autoStart demo={actor.isDemo} />
    </>
  );
}
