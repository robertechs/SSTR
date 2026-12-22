import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { ACCOUNT_SIZE, ASSOCIATED_TOKEN_PROGRAM_ID, NATIVE_MINT, TOKEN_PROGRAM_ID, createCloseAccountInstruction,
  createInitializeAccount3Instruction, getAssociatedTokenAddressSync, unpackAccount } from "@solana/spl-token";
import bs58 from "bs58";

// pump-fun/pump-public-docs, idl/{pump,pump_amm}.json. Only direct SOL/WSOL fees.
const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const SWAP = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
const pda = (program, seed, owner) => PublicKey.findProgramAddressSync(
  [Buffer.from(seed), ...(owner ? [owner.toBuffer()] : [])], program)[0];
const account = (pubkey, isWritable = false) => ({ pubkey, isWritable, isSigner: false });
const events = (program) => [account(pda(program, "__event_authority")), account(program)];

export function vaults(creator) {
  const curve = pda(PUMP, "creator-vault", creator);
  const authority = pda(SWAP, "creator_vault", creator);
  return { curve, authority, swap: getAssociatedTokenAddressSync(NATIVE_MINT, authority, true) };
}

// Recent v3 curve trades and v2 pool trades can accrue creator fees on the
// coin before they reach the wallet vaults. Older short layouts have no bucket.
function mintAccounts(mint) {
  const bondingCurve = pda(PUMP, "bonding-curve", mint);
  const poolOwner = pda(PUMP, "pool-authority", mint);
  const pool = PublicKey.findProgramAddressSync([Buffer.from("pool"), Buffer.alloc(2),
    poolOwner.toBuffer(), mint.toBuffer(), NATIVE_MINT.toBuffer()], SWAP)[0];
  return [bondingCurve, pool];
}

function bucket(info, program, discriminator, offset, creatorOffset, quoteOffset, creator) {
  if (!info || info.data.length < offset + 8) return 0n;
  const data = info.data;
  if (!info.owner.equals(program) || !data.subarray(0, 8).equals(Buffer.from(discriminator)))
    throw Error("Unexpected mint account");
  if (!data.subarray(creatorOffset, creatorOffset + 32).equals(creator.toBuffer())) return 0n;
  const quote = new PublicKey(data.subarray(quoteOffset, quoteOffset + 32));
  if (!quote.equals(NATIVE_MINT) && !(program.equals(PUMP) && quote.equals(PublicKey.default))) return 0n;
  return data.readBigUInt64LE(offset);
}

export async function balances(rpc, creator, mint) {
  const { curve, authority, swap } = vaults(creator);
  const extra = mint ? mintAccounts(mint) : [];
  const { value: [sol, wsol, curveInfo, poolInfo], context } =
    await rpc.getMultipleAccountsInfoAndContext([curve, swap, ...extra], "confirmed");
  const curveFees = bucket(curveInfo, PUMP, [23,183,248,55,96,216,172,96], 125, 49, 83, creator);
  const poolFees = bucket(poolInfo, SWAP, [241,154,109,4,17,177,109,188], 279, 211, 75, creator);
  let bonding = 0n, amm = 0n;
  if (sol) {
    if (!sol.owner.equals(SystemProgram.programId) || sol.data.length || !Number.isSafeInteger(sol.lamports))
      throw Error("Unexpected curve vault");
    const rent = await rpc.getMinimumBalanceForRentExemption(0, "confirmed");
    if (!Number.isSafeInteger(rent) || rent <= 0) throw Error("Invalid rent");
    bonding = BigInt(Math.max(0, sol.lamports - rent));
  }
  if (wsol) {
    const token = unpackAccount(swap, wsol);
    if (!token.mint.equals(NATIVE_MINT) || !token.owner.equals(authority) || !token.isNative ||
        !token.isInitialized || token.isFrozen) throw Error("Unexpected swap vault");
    amm = token.amount;
  }
  bonding += curveFees;
  amm += poolFees;
  return { mint, curveFees, poolFees, bonding, amm, total: bonding + amm, slot: context.slot };
}

export async function claimInstructions(rpc, creator, { mint, curveFees, poolFees, bonding, amm }) {
  const { curve, authority, swap } = vaults(creator);
  const instructions = [], signers = [];
  if (mint) {
    const [bondingCurve, pool] = mintAccounts(mint);
    const payer = { ...account(creator, true), isSigner: true };
    const ata = owner => account(getAssociatedTokenAddressSync(NATIVE_MINT, owner, true), true);
    const data = Buffer.from([32,246,191,52,8,201,73,186]);
    if (curveFees > 0n) instructions.push(new TransactionInstruction({
      programId: PUMP, data,
      keys: [payer, account(pda(PUMP, "global")), account(mint), account(NATIVE_MINT),
        account(TOKEN_PROGRAM_ID), account(ASSOCIATED_TOKEN_PROGRAM_ID), account(SystemProgram.programId),
        account(bondingCurve, true), ata(bondingCurve), account(curve, true), ata(curve), ...events(PUMP)],
    }));
    if (poolFees > 0n) instructions.push(new TransactionInstruction({
      programId: SWAP, data,
      keys: [payer, account(pda(SWAP, "global_config")), account(pool, true), account(NATIVE_MINT),
        account(TOKEN_PROGRAM_ID), ata(pool), account(authority), account(swap, true),
        account(SystemProgram.programId), account(ASSOCIATED_TOKEN_PROGRAM_ID), ...events(SWAP)],
    }));
  }
  if (bonding > 0n) instructions.push(new TransactionInstruction({
    programId: PUMP, data: Buffer.from([20,22,86,123,198,28,219,132]),
    keys: [account(creator, true), account(curve, true), account(SystemProgram.programId), ...events(PUMP)],
  }));
  if (amm > 0n) {
    // Unwrap only the WSOL received here, never close the creator's existing ATA.
    const temporary = Keypair.generate();
    signers.push(temporary);
    const rent = await rpc.getMinimumBalanceForRentExemption(ACCOUNT_SIZE, "confirmed");
    if (!Number.isSafeInteger(rent) || rent <= 0) throw Error("Invalid rent");
    instructions.push(
      SystemProgram.createAccount({ fromPubkey: creator, newAccountPubkey: temporary.publicKey,
        lamports: rent, space: ACCOUNT_SIZE, programId: TOKEN_PROGRAM_ID }),
      createInitializeAccount3Instruction(temporary.publicKey, NATIVE_MINT, creator),
      new TransactionInstruction({
        programId: SWAP, data: Buffer.from([160,57,89,42,181,139,43,66]),
        keys: [account(NATIVE_MINT), account(TOKEN_PROGRAM_ID), account(creator),
          account(authority), account(swap, true), account(temporary.publicKey, true), ...events(SWAP)],
      }),
      createCloseAccountInstruction(temporary.publicKey, creator, creator),
    );
  }
  return { instructions, signers };
}

export function grossClaim(meta, creator) {
  // The temporary account is opened and closed within the claim. Rent cancels out.
  const before = meta?.preBalances?.[0], after = meta?.postBalances?.[0], fee = meta?.fee;
  if (meta?.err || ![before, after, fee].every(n => Number.isSafeInteger(n) && n >= 0))
    throw Error("Cannot reconcile claim");
  const net = BigInt(after) - BigInt(before) + BigInt(fee);
  // Read actual vault outflows. A first-time mint sweep may also debit the payer
  // for rent on a permanent vault, which is independent of the gross fees.
  const { curve, swap } = vaults(creator);
  let gross = 0n;
  for (const group of meta.innerInstructions ?? []) {
    for (const { programId, parsed } of group.instructions) {
      const info = parsed?.info;
      if (programId.equals(SystemProgram.programId) && parsed?.type === "transfer" &&
          info.source === curve.toBase58() && info.destination === creator.toBase58()) {
        if (!Number.isSafeInteger(info.lamports)) throw Error("Invalid curve payout");
        gross += BigInt(info.lamports);
      }
      if (programId.equals(TOKEN_PROGRAM_ID) && ["transfer","transferChecked"].includes(parsed?.type) &&
          info.source === swap.toBase58()) gross += BigInt(info.amount ?? info.tokenAmount.amount);
    }
  }
  if (gross < net || gross < 0n || gross - net > 10_000_000n || gross > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("Invalid claim");
  return gross;
}

export function mainnet(url) {
  if (new URL(url).protocol !== "https:") throw Error("HTTPS required");
  return new Connection(url, {
    commitment: "confirmed", disableRetryOnRateLimit: true,
    fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(8000) }),
  });
}

export async function prepare(rpc, dev, instructions, signers = [], minContextSlot) {
  const { blockhash, lastValidBlockHeight } = await rpc.getLatestBlockhash({ commitment: "confirmed", minContextSlot });
  const tx = new Transaction({ feePayer: dev.publicKey, recentBlockhash: blockhash }).add(...instructions);
  tx.sign(dev, ...signers);
  const raw = tx.serialize();
  const simulation = await rpc.simulateTransaction(VersionedTransaction.deserialize(raw),
    { sigVerify: true, commitment: "confirmed", minContextSlot });
  if (simulation.value.err) throw Error("Preflight failed");
  return { signature: bs58.encode(tx.signature), signed_transaction: raw.toString("base64"), last_valid_height: lastValidBlockHeight };
}

export function payment(creator, row) {
  if (!Array.isArray(row.private_key) || row.private_key.length !== 64 ||
      !row.private_key.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) throw Error("Invalid saved key");
  const wallet = Keypair.fromSecretKey(Uint8Array.from(row.private_key));
  if (wallet.publicKey.toBase58() !== row.destination || creator.equals(wallet.publicKey) ||
      !Number.isSafeInteger(row.claimed_lamports) || row.claimed_lamports <= 0) throw Error("Invalid saved payment");
  return SystemProgram.transfer({ fromPubkey: creator, toPubkey: wallet.publicKey, lamports: BigInt(row.claimed_lamports) });
}

export function verifiedBytes(creator, row, signature) {
  const bytes = Buffer.from(row.signed_transaction, "base64");
  const tx = Transaction.from(bytes);
  if (!tx.feePayer.equals(creator) || !tx.verifySignatures() || bs58.encode(tx.signature) !== signature)
    throw Error("Invalid pending transaction");
  if (["sending","transfer_review"].includes(row.stage)) {
    const expected = new Transaction({ feePayer: creator, recentBlockhash: tx.recentBlockhash }).add(payment(creator, row));
    if (!tx.serializeMessage().equals(expected.serializeMessage())) throw Error("Transfer mismatch");
  }
  return bytes;
}
