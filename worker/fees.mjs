import { Keypair } from "@solana/web3.js";
import { balances, claimInstructions, grossClaim, payment, prepare, verifiedBytes } from "./solana.mjs";

export async function spot() {
  const response = await fetch("https://api.coinbase.com/v2/prices/SOL-USD/spot", {
    signal: AbortSignal.timeout(4000), redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw Error("Coinbase unavailable");
  const { data } = await response.json();
  if (data?.base !== "SOL" || data.currency !== "USD") throw Error("Invalid price pair");
  return data.amount;
}

export function eligible(lamports, price) {
  if (typeof price !== "string" || !/^\d{1,10}(\.\d{1,18})?$/.test(price)) throw Error("Invalid price");
  const [whole, fraction = ""] = price.split(".");
  const units = BigInt(whole + fraction);
  if (units <= 0n) throw Error("Nonpositive price");
  return lamports * units >= 252_000_000_000n * 10n ** BigInt(fraction.length);
}

export async function observe(rpc, creator, mint, getPrice = spot) {
  const [fees, price] = await Promise.all([balances(rpc, creator, mint), getPrice()]);
  return { ...fees, price, eligible: eligible(fees.total, price) };
}

// Recover a pending signature before considering another claim. The database enforces
// one open order per creator, and each transition is conditional on the previous stage.
export async function tick({ rpc, dev, db, mint, getPrice, onPoll }) {
  const creator = dev.publicKey;
  let row = await db.active();
  if (!row) {
    onPoll?.();
    const fees = await observe(rpc, creator, mint, getPrice);
    if (!fees.eligible) return "waiting";
    const { instructions, signers } = await claimInstructions(rpc, creator, fees);
    const { signature, ...wire } = await prepare(rpc, dev, instructions, signers, fees.slot);
    row = await db.insert({ stage: "claiming", sol_usd: fees.price, observed_lamports: String(fees.total),
      claim_signature: signature, ...wire });
  }
  if (row.stage === "transfer_failed") return row.stage;
  if (row.stage === "ready") {
    // This row was fetched afresh after the key was committed. Reconstruct it before signing.
    const { signature, ...wire } = await prepare(rpc, dev, [payment(creator, row)]);
    row = await db.update(row, { stage: "sending", transfer_signature: signature, ...wire });
  }
  const claim = ["claiming", "claim_review"].includes(row.stage);
  const signature = claim ? row.claim_signature : row.transfer_signature;
  const raw = verifiedBytes(creator, row, signature);
  const { value: [status] } = await rpc.getSignatureStatuses([signature], { searchTransactionHistory: true });
  if (status?.confirmationStatus === "finalized") {
    let patch;
    if (status.err) {
      patch = { stage: claim ? "claim_failed" : "transfer_failed" };
    } else if (claim) {
      const tx = await rpc.getParsedTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
      if (!tx?.meta) return row.stage;
      if (tx.transaction.signatures[0] !== signature || !tx.transaction.message.accountKeys[0].pubkey.equals(creator))
        throw Error("Claim receipt mismatch");
      const amount = grossClaim(tx.meta, creator);
      if (amount === 0n) patch = { stage: "claim_failed" };
      else {
        const wallet = Keypair.generate();
        patch = { stage: "ready", claimed_lamports: String(amount), destination: wallet.publicKey.toBase58(),
          private_key: Array.from(wallet.secretKey) };
      }
    } else {
      patch = { stage: "funded", funded_at: new Date().toISOString() };
    }
    await db.update(row, { ...patch, signed_transaction: null });
    return patch.stage;
  }
  if (status || row.stage.endsWith("_review")) return row.stage;
  if (await rpc.getBlockHeight("finalized") > row.last_valid_height) {
    // A missing RPC record is not proof of failure. Keep reconciling this signature only.
    const stage = claim ? "claim_review" : "transfer_review";
    await db.update(row, { stage });
    return stage;
  }
  // A lost HTTP response may follow a successful submission. Only replay identical bytes.
  const sent = await rpc.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 2 });
  if (sent !== signature) throw Error("RPC signature mismatch");
  return row.stage;
}
