/** Instant feedback while a page loads, instead of a frozen-looking screen. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse">
      <div className="h-8 w-64 rounded-lg bg-line" />
      <div className="mt-3 h-4 w-96 max-w-full rounded bg-line/70" />
      <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-white ring-1 ring-black/[0.04]" />)}
      </div>
      <div className="mt-6 h-64 rounded-2xl bg-white ring-1 ring-black/[0.04]" />
    </div>
  );
}
