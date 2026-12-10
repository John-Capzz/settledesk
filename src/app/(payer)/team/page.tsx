import type { Metadata } from "next";
import { Card, DateTime, PageHeader, Table, Td } from "@/components/ui";
import { InviteTeammate } from "@/components/InviteTeammate";
import { ROLE_TITLE } from "@/lib/actor";
import { payerActor } from "@/lib/actor-server";
import { db } from "@/lib/database/db";
import { listMembers, workspaceName } from "@/features/auth/service";

export const metadata: Metadata = { title: "Team" };

/** Who shares this workspace, and teammate invites (maker-checker needs a second person). */
export default async function TeamPage() {
  const actor = await payerActor();
  const q = await db();
  const ws = actor.workspaceId!;
  const [name, members] = await Promise.all([workspaceName(q, ws), listMembers(q, ws)]);
  const approvers = members.filter((m) => m.role === "approver" || m.role === "admin").length;

  return (
    <>
      <PageHeader eyebrow="Workspace" title={name}
        subtitle="Everyone here shares the same suppliers, invoices and payments. Nobody outside this workspace can see them." />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card title="Invite a teammate"
          description={actor.isDemo
            ? "Invites are turned off in the shared demo. Sign up to get your own workspace and invite your team."
            : approvers === 0 || (approvers === 1 && actor.role === "approver" && members.filter((m) => m.role === "operator").length === 0)
              ? "Maker-checker: the person who prepares an invoice can't approve it. Invite a second person so invoices can be approved."
              : "Create a one-time link. Whoever opens it signs up straight into this workspace with the role you pick."}>
          {actor.isDemo ? null : <InviteTeammate canInviteApprover={approvers === 0 || actor.role === "approver" || actor.role === "admin"} />}
          {!actor.isDemo && approvers > 0 && actor.role === "operator" && (
            <p className="mt-3 text-xs text-muted">Only an approver can invite another approver, so an operator can&apos;t create a second identity to approve their own invoices.</p>
          )}
        </Card>
        <Card title={`Members (${members.length})`} padded={false}>
          <Table head={["Name", "Role", "Email", "Joined"]} empty="No members yet.">
            {members.map((m) => (
              <tr key={m.id}>
                <Td><span className="font-medium text-ink">{m.name}</span>{m.id === actor.id && <span className="ml-2 text-xs text-muted">(you)</span>}</Td>
                <Td>{ROLE_TITLE[m.role]}</Td>
                <Td className="text-muted">{m.email ?? "Demo profile"}</Td>
                <Td><DateTime value={m.created_at} dateOnly /></Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
