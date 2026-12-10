/** SettleDesk mark: an "S" settlement stroke with a green "verified" dot. Same artwork as app/icon.svg. */
export function LogoMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden="true">
      <defs>
        <linearGradient id="sd-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2b7bff" />
          <stop offset="0.55" stopColor="#0a47c2" />
          <stop offset="1" stopColor="#071538" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#sd-logo-g)" />
      <path d="M42 20.5c-1.6-3.4-5.4-5.5-10.2-5.5-6.2 0-10.3 3.3-10.3 8.2 0 11.4 21.3 6.4 21.3 17.6 0 5-4.4 8.2-10.8 8.2-5 0-9-2.2-10.6-6"
        fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      <circle cx="47.5" cy="47.5" r="6.5" fill="#09be67" stroke="#071538" strokeWidth="3" />
    </svg>
  );
}

export function Logo({ light = true, size = 28 }: { light?: boolean; size?: number }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={size} className="shrink-0 rounded-[8px] ring-1 ring-white/15" />
      <span className={`font-display text-[15px] font-semibold uppercase tracking-[0.08em] ${light ? "text-white" : "text-ink"}`}>SettleDesk</span>
    </span>
  );
}
