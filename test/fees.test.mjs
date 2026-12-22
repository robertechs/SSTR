import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SystemProgram, Transaction, SystemInstruction } from "@solana/web3.js";
import { AccountLayout, NATIVE_MINT, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import { balances, claimInstructions, grossClaim, payment, vaults } from "../worker/solana.mjs";
import { eligible, tick } from "../worker/fees.mjs";
import { GET } from "../api/fee-orders.js";

const rent = 890880;
const randomKey = () => Keypair.generate().publicKey;
function fixture() {
  const dev = Keypair.generate(), creator = dev.publicKey;
  const { curve, swap, authority } = vaults(creator);
  const data = Buffer.alloc(AccountLayout.span);
  NATIVE_MINT.toBuffer().copy(data);
  authority.toBuffer().copy(data, 32);
  data.writeBigUInt64LE(2_000_000_000n, 64);
  data[108] = 1;
  data.writeUInt32LE(1, 109);
  const accounts = [
    { data: Buffer.alloc(0), owner: SystemProgram.programId, lamports: rent + 2000000000 },
    { data, owner: TOKEN_PROGRAM_ID },
  ];
  const meta = {
    err: null, preBalances: [50000000], postBalances: [4050000009 - 10000], fee: 10000,
    innerInstructions: [{ instructions: [
      { programId: SystemProgram.programId, parsed: { type: "transfer", info: {
        source: curve.toBase58(), destination: creator.toBase58(), lamports: 2000000009 } } },
      { programId: TOKEN_PROGRAM_ID, parsed: { type: "transferChecked", info: {
        source: swap.toBase58(), tokenAmount: { amount: "2000000000" } } } },
    ] }],
  };
  let row;
  const db = {
    active: async () => structuredClone(row),
    insert: async data => {
      assert.equal(row, undefined);
      row = { ...data, id: 1 };
      return structuredClone(row);
    },
    update: async (current, patch) => {
      assert.equal(row.stage, current.stage);
      row = { ...row, ...patch };
      if (row.claimed_lamports) row.claimed_lamports = Number(row.claimed_lamports);
      return structuredClone(row);
    },
  };
  const sent = [], statuses = new Map();
  const rpc = {
    getMultipleAccountsInfoAndContext: async () => ({ value: accounts, context: { slot: 10 } }),
    getMinimumBalanceForRentExemption: async size => size ? 2039280 : rent,
    getLatestBlockhash: async () => ({ blockhash: randomKey().toBase58(), lastValidBlockHeight: 100 }),
    simulateTransaction: async () => ({ value: { err: null } }),
    getBlockHeight: async () => 50,
    getSignatureStatuses: async ([sig]) => ({ value: [statuses.get(sig)] }),
    sendRawTransaction: async raw => {
      const tx = Transaction.from(raw);
      assert.ok(tx.verifySignatures());
      if (tx.instructions.length === 1 && tx.instructions[0].programId.equals(SystemProgram.programId)) {
        assert.equal(row.stage, "sending");
        assert.ok(row.private_key);
      }
      sent.push(raw);
      return bs58.encode(tx.signature);
    },
    getParsedTransaction: async signature => ({ meta, transaction: {
      signatures: [signature], message: { accountKeys: [{ pubkey: creator }] },
    } }),
  };
  const context = { rpc, db, dev, getPrice: async () => "63" };
  return { ...context, creator, meta, accounts, sent, statuses, step: () => tick(context) };
}

test("uses an exact inclusive $252 boundary, with no rounded-up claims", () => {
  assert.equal(eligible(3999999999n, "63.00"), false);
  assert.equal(eligible(4000000000n, "63.00"), true);
  assert.equal(eligible(4000000000n, "62.999999999999999999"), false);
  assert.equal(eligible(5000000000n, "57.43"), true);
  for (const bad of ["", "0", "-1", "NaN", "Infinity", null]) assert.throws(() => eligible(1n, bad));
});

test("counts SOL above rent and WSOL independently, excluding empty accounts", async () => {
  const { rpc, creator, accounts, sent, step } = fixture();
  const read = async () => (await balances(rpc, creator)).total;
  assert.equal(await read(), 4000000000n);
  const swap = accounts.pop();
  assert.equal(await read(), 2000000000n);
  assert.equal(await step(), "waiting");
  assert.equal(sent.length, 0);
  accounts[0].lamports = rent - 1;
  assert.equal(await read(), 0n);
  accounts.splice(0, 1, null, swap);
  assert.equal(await read(), 2000000000n);
  const { instructions } = await claimInstructions(rpc, creator, await balances(rpc, creator));
  assert.equal(instructions.length, 4);
  assert.ok(!instructions.at(-1).keys[0].pubkey.equals(getAssociatedTokenAddressSync(NATIVE_MINT, creator)));
});

test("optional mint buckets use the on-chain creator and SOL quote", async () => {
  const { rpc, creator, accounts } = fixture();
  const mint = randomKey();
  const { instructions } = await claimInstructions(rpc, creator, { bonding: 1n, amm: 1n });
  const curve = Buffer.alloc(133), pool = Buffer.alloc(287);
  Buffer.from([23,183,248,55,96,216,172,96]).copy(curve);
  Buffer.from([241,154,109,4,17,177,109,188]).copy(pool);
  creator.toBuffer().copy(curve, 49);
  creator.toBuffer().copy(pool, 211);
  NATIVE_MINT.toBuffer().copy(pool, 75);
  curve.writeBigUInt64LE(50n, 125);
  pool.writeBigUInt64LE(30n, 279);
  accounts.push({ data: curve, owner: instructions[0].programId }, { data: pool, owner: instructions[3].programId });
  const fees = await balances(rpc, creator, mint);
  assert.equal(fees.total, 4000000080n);
  assert.equal((await claimInstructions(rpc, creator, fees)).instructions.length, 7);
  randomKey().toBuffer().copy(pool, 211);
  randomKey().toBuffer().copy(curve, 83);
  assert.equal((await balances(rpc, creator, mint)).total, 4000000000n);
});

test("restarts replay identical bytes, save and verify the key, and fund the actual claim once", async () => {
  const { db, step, sent, statuses, creator } = fixture();
  assert.equal(await step(), "claiming");
  const claim = await db.active();
  await step();
  assert.deepEqual(sent[0], sent[1]);
  statuses.set(claim.claim_signature, { confirmationStatus: "finalized", err: null });
  assert.equal(await step(), "ready");
  const saved = await db.active();
  assert.equal(saved.claimed_lamports, 4000000009);
  assert.equal(saved.private_key.length, 64);
  assert.throws(() => payment(creator, { ...saved, destination: randomKey().toBase58() }));
  assert.equal(sent.length, 2);
  assert.equal(await step(), "sending");
  const transfer = await db.active();
  assert.equal(transfer.destination, saved.destination);
  const ix = SystemInstruction.decodeTransfer(Transaction.from(sent[2]).instructions[0]);
  assert.equal(ix.lamports, 4000000009n);
  assert.equal(ix.toPubkey.toBase58(), saved.destination);
  await step();
  assert.deepEqual(sent[2], sent[3]);
  statuses.set(transfer.transfer_signature, { confirmationStatus: "confirmed", err: null });
  assert.equal(await step(), "sending");
  statuses.set(transfer.transfer_signature, { confirmationStatus: "finalized", err: null });
  assert.equal(await step(), "funded");
  assert.equal(sent.length, 4);
  assert.equal((await db.active()).transfer_signature, transfer.transfer_signature);
});

test("database failure or mismatched key blocks payment", async () => {
  const { db, step, sent, statuses } = fixture();
  await step();
  statuses.set((await db.active()).claim_signature, { confirmationStatus: "finalized", err: null });
  const update = db.update;
  db.update = async () => { throw Error("offline"); };
  await assert.rejects(step(), /offline/);
  db.update = update;
  await step();
  await update(await db.active(), { destination: randomKey().toBase58() });
  await assert.rejects(step(), /Invalid saved payment/);
  assert.equal(sent.length, 1);
});

test("an expired unknown signature remains locked for reconciliation", async () => {
  const { step, sent, rpc } = fixture();
  await step();
  rpc.getBlockHeight = async () => 101;
  assert.equal(await step(), "claim_review");
  assert.equal(await step(), "claim_review");
  assert.equal(sent.length, 1);
});

test("rejects unexplained balance changes", () => {
  const { meta, creator } = fixture();
  assert.throws(() => grossClaim({ ...meta, innerInstructions: [] }, creator));
  assert.throws(() => grossClaim({ ...meta, err: {} }, creator));
});

test("public route never returns privileged fields or unfinished links", async t => {
  const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key } = process.env;
  t.after(() => {
    for (const [name, value] of Object.entries({ NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key }))
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
  });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public";
  t.mock.method(globalThis, "fetch", async (endpoint, options) => {
    assert.equal(endpoint.pathname, "/rest/v1/sstr_fee_feed");
    assert.equal(options.headers.apikey, "public");
    return Response.json(["sending", "funded"].map((stage, i) => ({ stage, id: i+1, private_key: [7],
      signed_transaction: "secret", transfer_signature: "4".repeat(88), claimed_lamports: 42 })));
  });
  const { orders } = await (await GET()).json();
  assert.equal(orders[0].transactionSignature, null);
  assert.equal(orders[1].transactionSignature, "4".repeat(88));
  assert.doesNotMatch(JSON.stringify(orders), /private_key|secret/);
});

test("a lost transfer acknowledgement never creates a new destination or signature", async () => {
  const { step, rpc, db, statuses, sent } = fixture();
  await step();
  statuses.set((await db.active()).claim_signature, { confirmationStatus: "finalized", err: null });
  await step();
  const send = rpc.sendRawTransaction;
  rpc.sendRawTransaction = async raw => { await send(raw); throw Error("timeout"); };
  await assert.rejects(step(), /timeout/);
  const saved = await db.active();
  rpc.sendRawTransaction = send;
  await step();
  assert.deepEqual(sent[1], sent[2]);
  assert.deepEqual(await db.active(), saved);
  statuses.set(saved.transfer_signature, { confirmationStatus: "finalized", err: { InstructionError: [0, "error"] } });
  assert.equal(await step(), "transfer_failed");
  assert.equal(await step(), "transfer_failed");
  assert.equal(sent.length, 3);
});

test("failed claim or simulation never triggers a payment", async () => {
  const { step, rpc, db, statuses, sent } = fixture();
  const simulate = rpc.simulateTransaction;
  rpc.simulateTransaction = async () => ({ value: { err: "InsufficientFundsForFee" } });
  await assert.rejects(step(), /Preflight/);
  assert.equal(sent.length, 0);
  rpc.simulateTransaction = simulate;
  await step();
  statuses.set((await db.active()).claim_signature, { confirmationStatus: "finalized", err: "error" });
  assert.equal(await step(), "claim_failed");
  assert.equal((await db.active()).destination, undefined);
  assert.equal(sent.length, 1);
});
