"use client";

import Link from "next/link";
import { useEffect } from "react";
import { btn } from "@/components/ui";

/** Shown if a page fails to load (for example, a database hiccup). Nothing is changed by retrying. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="grid min-h-[60vh] place-items-center px-6 text-center">
      <div className="max-w-md">
        <h1 className="font-display text-[26px] font-semibold text-ink">This page didn&apos;t load</h1>
        <p className="mt-2 text-[15px] text-muted">Something went wrong while loading it. Your data is safe: loading a page never changes anything. Try again in a moment.</p>
        {error.digest && <p className="mt-2 font-mono text-[11px] text-faint">Reference: {error.digest}</p>}
        <div className="mt-6 flex justify-center gap-2">
          <button onClick={reset} className={btn.action}>Try again</button>
          <Link href="/dashboard" className={btn.secondary}>Dashboard</Link>
        </div>
      </div>
    </div>
  );
}
