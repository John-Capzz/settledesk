/**
 * Independently verify an Aevum transaction from the command line.
 *   npm run verify-tx -- 0x<hash>
 * Read-only: no keys, no signing.
 */
import { aevumClient } from "../src/lib/chain/client";
import { verifyTransaction } from "../src/lib/chain/verify";
import { formatToken } from "../src/lib/money";
import { links } from "../src/lib/chain/aevum";

const hash = process.argv[2];
if (!hash) {
  console.error("Usage: npm run verify-tx -- 0x<transaction hash>");
  process.exit(1);
}
const ev = await verifyTransaction(aevumClient(), hash);
console.log(JSON.stringify(ev, null, 2));
for (const t of ev.transfers) console.log(`  tUSD8 Transfer  ${t.from} -> ${t.to}  ${formatToken(t.value)}`);
console.log(`Explorer: ${links.tx(hash)}`);
