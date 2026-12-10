import { Card, DateTime, PageHeader, Table, Td } from "@/components/ui";
import { db } from "@/lib/database/db";
import { payerActor } from "@/lib/actor-server";
import { listAudit } from "@/features/audit/service";

export default async function AuditPage() {
  const actor = await payerActor();
  const entries = await listAudit(await db(), actor.workspaceId ?? null, { limit: 500 });
  return (
    <>
      <PageHeader eyebrow="Controls" title="Audit trail" subtitle="Append-only. The database rejects any edit or deletion of these records." />
      <Card>
        <Table head={["#", "When", "Actor", "Action", "Summary"]} empty="No events yet.">
          {entries.map((e) => (
            <tr key={e.id}>
              <Td className="tabular-nums text-faint">{e.id}</Td>
              <Td className="whitespace-nowrap"><DateTime value={e.occurred_at} /></Td>
              <Td className="whitespace-nowrap">{e.actor_label}</Td>
              <Td><code className="rounded bg-canvas px-1.5 py-0.5 text-xs">{e.action}</code></Td>
              <Td>
                {e.summary}
                {Object.keys(e.data ?? {}).length > 0 && (
                  <details className="mt-1"><summary className="cursor-pointer text-xs text-muted">Data</summary>
                    <pre className="mt-1 overflow-x-auto rounded bg-canvas p-2 text-xs">{JSON.stringify(e.data, null, 2)}</pre>
                  </details>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
