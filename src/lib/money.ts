/**
 * Exact token amounts. Amounts are always integer base units (bigint in code, NUMERIC/text at rest).
 * Never use floating point for money.
 */
import { TUSD8_DECIMALS } from "./chain/aevum";

const AMOUNT_RE = /^\d+(\.\d+)?$/;

/** "2500.5" -> 2500500000n for 6 decimals. Throws on invalid input or too many decimals. */
export function toBaseUnits(human: string, decimals = TUSD8_DECIMALS): bigint {
  const s = human.trim().replace(/,/g, "");
  if (!AMOUNT_RE.test(s)) throw new Error(`Invalid amount: "${human}"`);
  const [whole = "0", frac = ""] = s.split(".");
  if (frac.length > decimals) throw new Error(`Amount "${human}" has more than ${decimals} decimal places`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}

/** 2500500000n -> "2,500.50" (min 2 decimals, trailing zeros trimmed beyond that). */
export function formatAmount(base: bigint | string, decimals = TUSD8_DECIMALS, opts: { grouping?: boolean } = {}): string {
  const v = typeof base === "string" ? BigInt(base) : base;
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const unit = 10n ** BigInt(decimals);
  const whole = (abs / unit).toString();
  let frac = (abs % unit).toString().padStart(decimals, "0").replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  const grouped = opts.grouping === false ? whole : whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${grouped}.${frac}`;
}

export function formatToken(base: bigint | string): string {
  return `${formatAmount(base)} tUSD8`;
}
