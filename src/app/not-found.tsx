import Link from "next/link";
import { btn } from "@/components/ui";
import { LogoMark } from "@/components/Logo";

export default function NotFound() {
  return (
    <div className="grid min-h-[70vh] place-items-center px-6 text-center">
      <div>
        <LogoMark size={48} className="mx-auto rounded-xl" />
        <h1 className="mt-5 font-display text-[28px] font-semibold text-ink">We couldn&apos;t find that page</h1>
        <p className="mt-2 text-[15px] text-muted">The link may be old, or the record may not exist.</p>
        <div className="mt-6 flex justify-center gap-2">
          <Link href="/dashboard" className={btn.action}>Go to dashboard</Link>
          <Link href="/" className={btn.secondary}>Home</Link>
        </div>
      </div>
    </div>
  );
}
