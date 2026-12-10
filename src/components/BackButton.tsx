"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

const KEY = "sd_nav_depth";
const HOME = ["/dashboard", "/portal"];

/** Parent route: drop the last path segment; top-level sections go to the dashboard. */
export function parentOf(path: string, home = "/dashboard"): string {
  const parts = path.split("/").filter(Boolean);
  return parts.length > 1 ? `/${parts.slice(0, -1).join("/")}` : home;
}

/**
 * "← Back": returns to the previous page in this app. If the page was opened directly (a shared link,
 * a new tab), there is nothing in-app to go back to, so it goes up one level instead.
 */
export function BackButton({ home = "/dashboard" }: { home?: string }) {
  const path = usePathname();
  const router = useRouter();

  // Count in-app page views in this tab, so we know whether "back" stays inside SettleDesk.
  useEffect(() => {
    const n = Number(sessionStorage.getItem(KEY) ?? "0");
    sessionStorage.setItem(KEY, String(n + 1));
  }, [path]);

  if (HOME.includes(path)) return null;

  function goBack() {
    const depth = Number(sessionStorage.getItem(KEY) ?? "0");
    if (depth > 1 && window.history.length > 1) {
      sessionStorage.setItem(KEY, String(depth - 2)); // the effect adds one back on arrival
      router.back();
    } else {
      router.push(parentOf(path, home));
    }
  }

  return (
    <button type="button" onClick={goBack} aria-label="Go back to the previous page"
      className="group mb-4 inline-flex items-center gap-1.5 rounded-full bg-white py-1.5 pl-2 pr-3.5 text-[13px] font-medium text-muted ring-1 ring-inset ring-black/[0.08] transition-all duration-150 hover:-translate-x-0.5 hover:bg-action-tint hover:text-action hover:ring-action/30 active:scale-[0.97]">
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" className="transition-transform duration-150 group-hover:-translate-x-0.5">
        <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Back
    </button>
  );
}
