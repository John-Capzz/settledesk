import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { ROLE_TITLE } from "@/lib/actor";
import { currentActor } from "@/lib/actor-server";

export default async function SupplierLayout({ children }: { children: ReactNode }) {
  const actor = await currentActor();
  if (actor.role !== "supplier") redirect("/dashboard");
  return (
    <>
      <AppHeader variant="supplier" user={{ name: actor.name ?? actor.label, role: actor.role, roleTitle: ROLE_TITLE[actor.role], email: actor.email }} />
      <main className="mx-auto max-w-[1100px] px-4 pb-16 pt-8 sm:px-6">{children}</main>
      <footer className="mx-auto max-w-[1100px] px-6 pb-8 text-xs text-faint">
        SettleDesk supplier view · read-only · QDay Aevum Testnet (chain 44005), tUSD8 test tokens.
      </footer>
    </>
  );
}
