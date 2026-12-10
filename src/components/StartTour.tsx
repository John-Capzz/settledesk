"use client";

import { btn } from "./ui";

/** Opens the guided tour (the Tour component listens for "sd:tour"). */
export function StartTour({ label = "Start the guided tour", variant = "action" }: { label?: string; variant?: keyof typeof btn }) {
  return (
    <button type="button" className={`${btn[variant]} shrink-0 whitespace-nowrap !px-3.5 !py-1.5 !text-[13px]`} onClick={() => window.dispatchEvent(new Event("sd:tour"))}>
      {label}
    </button>
  );
}
