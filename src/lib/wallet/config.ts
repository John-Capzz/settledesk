import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { aevumTestnet } from "@/lib/chain/aevum";

/** Injected browser wallet only (MetaMask, Rabby, ...). No custody, no keys on the server. */
export const wagmiConfig = createConfig({
  chains: [aevumTestnet],
  connectors: [injected()],
  transports: { [aevumTestnet.id]: http() },
  ssr: true,
});
