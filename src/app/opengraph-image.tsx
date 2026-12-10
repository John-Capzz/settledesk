import { ImageResponse } from "next/og";
import { LOGO_DATA_URL } from "@/lib/brand";

export const alt = "SettleDesk: supplier payments, verified on-chain";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72,
        color: "white", background: "radial-gradient(120% 90% at 50% 120%, #1d6cf0 0%, #0b47b8 30%, #0a2a78 52%, #071538 72%, #040814 100%)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO_DATA_URL} width={84} height={84} alt="" />
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: 6 }}>SETTLEDESK</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 72, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>
            <span>Every supplier payment,</span><span>verified on-chain.</span>
          </div>
          <div style={{ fontSize: 30, opacity: 0.75 }}>Approve invoices, pay in tUSD8, reconcile automatically on QDay Aevum Testnet.</div>
        </div>
      </div>
    ),
    size,
  );
}
