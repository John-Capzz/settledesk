import { Card, PageHeader } from "./ui";

/** Honest placeholder for modules not built yet. */
export function Pending({ title, stage, what }: { title: string; stage: number; what: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Card><p className="text-sm text-zinc-600">{what}</p><p className="mt-2 text-xs text-zinc-500">Not built yet (Stage {stage}).</p></Card>
    </>
  );
}
