import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";
import { Sidebar } from "@/components/Sidebar";
import { DEMO_ACTORS } from "@/lib/actor";
import { currentActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { setActor } from "./actions";

export const metadata: Metadata = {
  title: "SettleDesk",
  description: "Supplier payment operations and stablecoin reconciliation on QDay Aevum Testnet",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const actor = await currentActor();
  const [counts] = await (await db()).query<{ open: number }>(
    `select count(*)::int as open from exceptions where status in ('open','investigating','awaiting_action')`);
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>
          <div className="flex min-h-screen">
            <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-zinc-200 bg-zinc-50 px-3 py-4">
              <div className="mb-5 px-3">
                <div className="text-[15px] font-semibold tracking-tight">SettleDesk</div>
                <div className="text-xs text-zinc-500">Apex Imports · Payables</div>
              </div>
              <Sidebar openExceptions={counts?.open ?? 0} />
              <div className="mt-auto space-y-3 px-3 text-xs text-zinc-500">
                <form action={setActor} className="grid gap-1">
                  <label htmlFor="actorId" className="font-medium text-zinc-600">Acting as</label>
                  <select id="actorId" name="actorId" defaultValue={actor.id} className="rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs text-zinc-800">
                    {DEMO_ACTORS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                  <button className="w-fit text-xs text-zinc-600 underline">Switch</button>
                  <span className="leading-snug text-zinc-400">Demo identity switcher, not authentication.</span>
                </form>
                <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-amber-800">
                  QDay Aevum <b>Testnet</b> · tUSD8 test tokens. No real funds or fiat settlement.
                </div>
              </div>
            </aside>
            <main className="min-w-0 flex-1 px-8 py-7">{children}</main>
          </div>
        </Providers>
      </body>
    </html>
  );
}
