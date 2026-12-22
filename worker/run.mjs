import { setTimeout as sleep } from "node:timers/promises";
import { config } from "dotenv";
import { Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { mainnet } from "./solana.mjs";
import { observe, tick } from "./fees.mjs";
import { orderStore } from "./store.mjs";

config({ quiet: true });
async function run() {
  const { RPC_URL, DEV_WALLET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, PUMP_MINT } = process.env;
  const dev = Keypair.fromSecretKey(bs58.decode(DEV_WALLET.trim()));
  const mint = PUMP_MINT ? new PublicKey(PUMP_MINT.trim()) : null;
  const rpc = mainnet(RPC_URL);
  const db = orderStore(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, dev.publicKey.toBase58());
  if (process.env.SOLANA_DEV_PRIVATE_KEY && process.env.SOLANA_FRESH_WALLET && process.env.SSTR_WALLET_WATCH !== "0")
    throw Error("Disable legacy watcher");
  console.log("Creator", dev.publicKey.toBase58(), mint ? "and mint " + mint : "(wallet vaults only)");
  const check = process.argv.includes("--check");
  let previous, verified = false, stopping = false, failures = 0;
  let nextPoll = 0;
  const onPoll = () => { nextPoll = Date.now() + 5000; };
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal, () => { stopping = true; });
  while (!stopping) {
    const start = Date.now();
    let interval = 5000;
    try {
      if (!verified) {
        if (await rpc.getGenesisHash() !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw Error("Wrong network");
        verified = true;
      }
      if (check) {
        const row = await db.active();
        const { bonding, amm, price, eligible } = await observe(rpc, dev.publicKey, mint);
        console.log({ curveLamports: String(bonding), swapLamports: String(amm), solUsd: price,
          eligible, pending: row?.stage ?? null });
        return;
      }
      const stage = await tick({ rpc, dev, db, mint, onPoll });
      // Continue observing during finality waits, but never start a second
      // payment from a snapshot taken while the previous order was open.
      if (stage !== "waiting" && Date.now() >= nextPoll) {
        onPoll();
        const snapshot = await observe(rpc, dev.publicKey, mint);
        if (snapshot.eligible && stage === "funded") nextPoll = 0;
      }
      if (previous !== stage || failures) console.log(new Date().toISOString(), stage);
      previous = stage;
      failures = 0;
      if (["claiming","sending"].includes(stage)) interval = 1500;
      if (stage === "ready") interval = 250;
      interval = Math.min(interval, nextPoll - start);
    } catch (error) {
      // RPC errors can include the URL, signed bytes or API credentials.
      const reason = /^Supabase HTTP \d{3}$|^Preflight failed$|^Wrong network$|^Coinbase unavailable$/.test(error.message)
        ? error.message : "Check RPC, Coinbase, database and pending order";
      console.error(new Date().toISOString(), reason);
      if (check) { process.exitCode = 1; return; }
      interval = Math.min(30000, 5000 * 2 ** Math.min(failures++, 3));
    }
    if (!stopping) await sleep(Math.max(250, interval - (Date.now() - start)));
  }
}
run().catch(() => {
  console.error("Check RPC_URL, DEV_WALLET (base58 keypair), Supabase credentials, optional PUMP_MINT and legacy watcher settings.");
  process.exitCode = 1;
});
