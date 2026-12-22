import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import bs58 from "bs58";

export const GP_PER_INTERVAL = 3_700_000_000;
export const USD_PER_INTERVAL = 150;
export const GP_PROCESS_DELAY_MS = 5_000;
export const COLLECTION_ACCOUNTS = ["12gorak1503", "NullClaus", "Arrowcast508", "List 2005", "40 Stone 488", "Kasp1sijus", "Clan Flintan"];
const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const RPC_TIMEOUT_MS = 12_000;
let devUsdcAccount;
const DEFAULT_STATE = () => ({
  version: 1,
  initialized: false,
  lastSignature: null,
  processed: {},
  balances: { SOL: { raw: 0, usd: 0 }, USDC: { raw: 0, usd: 0 } },
  orders: [],
  nextId: 1,
});

let state;
let connection;
let devWallet;
let freshWallet;
let watcherTimer;
let watcherBusy = false;
let watcherStarted = false;
let solPriceCache = { value: 0, time: 0 };
const stateFile = resolve(process.env.SSTR_WALLET_STATE_FILE || ".local/wallet-orders.json");

function loadState() {
  if (state) return state;
  try {
    const saved = JSON.parse(readFileSync(stateFile, "utf8"));
    state = { ...DEFAULT_STATE(), ...saved };
    state.balances = { ...DEFAULT_STATE().balances, ...state.balances };
    state.orders = Array.isArray(state.orders) ? state.orders : [];
    state.processed = state.processed || {};
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error("Local wallet state could not be read.");
    state = DEFAULT_STATE();
  }
  return state;
}

function saveState() {
  const current = loadState();
  mkdirSync(dirname(stateFile), { recursive: true });
  const temporary = `${stateFile}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(current, null, 2));
  renameSync(temporary, stateFile);
}

function configured() {
  return Boolean(process.env.SOLANA_DEV_PRIVATE_KEY && process.env.SOLANA_FRESH_WALLET);
}

function setupWallets() {
  if (devWallet) return;
  if (!configured()) throw new Error("Local Solana wallet is not configured.");
  devWallet = Keypair.fromSecretKey(bs58.decode(process.env.SOLANA_DEV_PRIVATE_KEY));
  freshWallet = new PublicKey(process.env.SOLANA_FRESH_WALLET);
  if (devWallet.publicKey.equals(freshWallet)) throw new Error("Fresh wallet must differ from dev wallet.");
  connection = new Connection(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", { commitment: "confirmed", disableRetryOnRateLimit: false });
  getAssociatedTokenAddress(USDC_MINT, devWallet.publicKey, false, TOKEN_PROGRAM, ASSOCIATED_TOKEN_PROGRAM_ID)
    .then(async (account) => {
      devUsdcAccount = account;
      connection.onAccountChange(account, () => {
        tick().catch((error) => console.error("Local wallet notification:", error.message));
      }, "confirmed");
    })
    .catch((error) => console.error("Local wallet notification unavailable:", error.message));
}

function now() {
  return Date.now();
}

function iso(time) {
  return new Date(time).toISOString();
}

function publicOrder(order) {
  return {
    id: order.id,
    reference: order.reference,
    created_at: order.created_at,
    rs3_gp: GP_PER_INTERVAL,
    usd: USD_PER_INTERVAL,
    asset: order.asset,
    amount: order.amount,
    status: order.gpCreditedAt ? "delivered" : "ordered",
    stage: order.stage,
    targetAccount: order.targetAccount,
    transactionSignature: order.signature || null,
    gpReadyAt: order.gpReadyAt || null,
    collectUntil: order.collectUntil || null,
    gpCreditedAt: order.gpCreditedAt || null,
    completedAt: order.completedAt || null,
    error: order.error || null,
    local: true,
  };
}

export function getLocalOrders() {
  const current = loadState();
  advanceOrders(current);
  return {
    enabled: configured(),
    orders: current.orders.slice().sort((a, b) => b.createdAt - a.createdAt).map(publicOrder),
  };
}

function localParts(current = loadState()) {
  const orders = current.orders.map(publicOrder);
  const completed = current.orders.filter((order) => order.completedAt && order.targetAccount);
  const credited = current.orders.filter((order) => order.gpCreditedAt);
  const gpByAccount = {};
  for (const order of credited) {
    if (!order.completedAt && order.targetAccount) gpByAccount[order.targetAccount] = (gpByAccount[order.targetAccount] || 0) + GP_PER_INTERVAL / 1e6;
  }
  const entries = completed.map((order) => ({
    id: `local-hat-${order.id}`,
    account_name: order.targetAccount,
    occurred_at: iso(order.completedAt),
    kind: "hat_acquisition",
    hat_quantity: 1,
    rs3_gp: GP_PER_INTERVAL,
    funding: "local",
    notes: `Local Solana order ${order.reference}`,
  }));
  return {
    orders,
    entries,
    gpByAccount,
    purchasedGp: current.orders.length * GP_PER_INTERVAL,
    deliveredGp: credited.length * GP_PER_INTERVAL,
    spentGp: completed.length * GP_PER_INTERVAL,
    hats: completed.length,
  };
}

export function mergeLocalLedger(base) {
  const current = loadState();
  advanceOrders(current);
  if (!current.orders.length) return base;
  const local = localParts(current);
  const summary = base.summary || {};
  const hats = Number(summary.hats || 0) + local.hats;
  const spentGp = Number(summary.spentGp || 0) + local.spentGp;
  return {
    ...base,
    summary: {
      ...summary,
      hats,
      gp: Number(summary.gp || 0) + local.deliveredGp - local.spentGp,
      deliveredGp: Number(summary.deliveredGp || 0) + local.deliveredGp,
      purchasedGp: Number(summary.purchasedGp || 0) + local.purchasedGp,
      spentGp,
      pendingGp: Number(summary.pendingGp || 0) + local.purchasedGp - local.deliveredGp,
      costPerHat: hats ? Math.round(spentGp / hats) : 0,
    },
    orders: [...local.orders, ...(base.orders || [])],
    entries: [...local.entries, ...(base.entries || [])],
    localGpByAccount: local.gpByAccount,
  };
}

export function selectHatAccount(orders = []) {
  const reserved = new Set(orders.map((order) => order.targetAccount).filter(Boolean));
  reserved.add("NullClaus");
  return COLLECTION_ACCOUNTS.find((name) => !reserved.has(name)) || null;
}

async function solUsdPrice() {
  if (now() - solPriceCache.time < 30_000 && solPriceCache.value > 0) return solPriceCache.value;
  const response = await fetch("https://api.coinbase.com/v2/prices/SOL-USD/spot", { signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw new Error("SOL/USD price unavailable.");
  const data = await response.json();
  const value = Number(data?.data?.amount);
  if (!(value > 0)) throw new Error("SOL/USD price unavailable.");
  solPriceCache = { value, time: now() };
  return value;
}

function tokenDelta(transaction, owner, mint) {
  const balances = (side) => transaction?.meta?.[side] || [];
  const amount = (entry) => BigInt(entry.uiTokenAmount?.amount || "0");
  const relevant = (entry) => entry.mint === mint && entry.owner === owner;
  const before = balances("preTokenBalances").filter(relevant).reduce((sum, entry) => sum + amount(entry), 0n);
  const after = balances("postTokenBalances").filter(relevant).reduce((sum, entry) => sum + amount(entry), 0n);
  return after - before;
}

function solDelta(transaction, address) {
  const keys = transaction?.transaction?.message?.accountKeys || [];
  let delta = 0n;
  keys.forEach((key, index) => {
    if ((key.pubkey || key) !== address) return;
    const before = BigInt(transaction.meta?.preBalances?.[index] || 0);
    const after = BigInt(transaction.meta?.postBalances?.[index] || 0);
    delta += after - before;
  });
  return delta;
}

function createOrder(asset, raw, usd) {
  const current = loadState();
  const targetAccount = selectHatAccount(current.orders);
  if (!targetAccount) {
    current.paused = true;
    return null;
  }
  const id = current.nextId++;
  const createdAt = now();
  const order = {
    id: `local-${id}`,
    reference: `SSTR-${String(id).padStart(4, "0")}`,
    createdAt,
    created_at: iso(createdAt),
    asset,
    amount: raw.toString(),
    usd,
    stage: "transfer_pending",
    targetAccount,
    attempts: 0,
  };
  current.orders.push(order);
  saveState();
  return order;
}

function createOrdersFromBalances() {
  const current = loadState();
  if (current.paused) return;
  for (const asset of ["USDC", "SOL"]) {
    const balance = current.balances[asset];
    while (balance.usd >= USD_PER_INTERVAL - 0.000001 && balance.raw > 0) {
      const raw = asset === "USDC"
        ? Math.min(balance.raw, 150_000_000)
        : Math.floor(balance.raw * (USD_PER_INTERVAL / balance.usd));
      if (!(raw > 0)) break;
      const order = createOrder(asset, raw, USD_PER_INTERVAL);
      if (!order) break;
      balance.raw -= raw;
      balance.usd = Math.max(0, balance.usd - USD_PER_INTERVAL);
    }
  }
  saveState();
}

async function processIncoming(signature) {
  const current = loadState();
  if (current.processed[signature]) return;
  const { result: transaction } = await connection._rpcRequest("getTransaction", [signature, {
    commitment: "confirmed",
    encoding: "jsonParsed",
    maxSupportedTransactionVersion: 0,
  }]);
  if (!transaction || transaction.meta?.err) {
    current.processed[signature] = true;
    saveState();
    return;
  }
  const address = devWallet.publicKey.toBase58();
  const deposits = [];
  const usdc = tokenDelta(transaction, address, USDC_MINT.toBase58());
  if (usdc > 0n) deposits.push({ asset: "USDC", raw: Number(usdc), usd: Number(usdc) / 1e6 });
  const sol = solDelta(transaction, address);
  if (sol > 0n) deposits.push({ asset: "SOL", raw: Number(sol), usd: Number(sol) / 1e9 * await solUsdPrice() });
  for (const deposit of deposits) {
    if (!Number.isSafeInteger(deposit.raw) || deposit.raw <= 0 || !(deposit.usd > 0)) continue;
    current.balances[deposit.asset].raw += deposit.raw;
    current.balances[deposit.asset].usd += deposit.usd;
  }
  current.processed[signature] = true;
  current.lastSignature = signature;
  saveState();
  createOrdersFromBalances();
}

async function pollFunding() {
  const current = loadState();
  const signatures = [];
  let before;
  do {
    const batch = await connection.getSignaturesForAddress(devWallet.publicKey, {
      commitment: "confirmed",
      limit: 100,
      ...(before ? { before } : {}),
      ...(current.lastSignature ? { until: current.lastSignature } : {}),
    });
    signatures.push(...batch);
    before = batch.at(-1)?.signature;
    if (batch.length < 100) break;
  } while (before);
  if (!current.initialized) {
    current.initialized = true;
    current.lastSignature = signatures[0]?.signature || null;
    saveState();
    return;
  }
  const fresh = signatures.filter((item) => !item.err && !current.processed[item.signature]).reverse();
  for (const item of fresh) await processIncoming(item.signature);
  if (signatures[0]) {
    current.lastSignature = signatures[0].signature;
    saveState();
  }
}

async function sendOrderTransfer(order) {
  const amount = BigInt(order.amount);
  const latest = await connection.getLatestBlockhash("confirmed");
  const transaction = new Transaction({ feePayer: devWallet.publicKey, recentBlockhash: latest.blockhash });
  if (order.asset === "SOL") {
    transaction.add(SystemProgram.transfer({ fromPubkey: devWallet.publicKey, toPubkey: freshWallet, lamports: amount }));
  } else {
    const fromAta = await getAssociatedTokenAddress(USDC_MINT, devWallet.publicKey, false, TOKEN_PROGRAM, ASSOCIATED_TOKEN_PROGRAM_ID);
    const toAta = await getAssociatedTokenAddress(USDC_MINT, freshWallet, false, TOKEN_PROGRAM, ASSOCIATED_TOKEN_PROGRAM_ID);
    if (!await connection.getAccountInfo(toAta, "confirmed")) {
      transaction.add(createAssociatedTokenAccountInstruction(devWallet.publicKey, toAta, freshWallet, USDC_MINT, TOKEN_PROGRAM, ASSOCIATED_TOKEN_PROGRAM_ID));
    }
    transaction.add(createTransferCheckedInstruction(fromAta, USDC_MINT, toAta, devWallet.publicKey, amount, 6, [], TOKEN_PROGRAM));
  }
  transaction.sign(devWallet);
  const signature = bs58.encode(transaction.signatures[0].signature);
  const current = loadState();
  order.signature = signature;
  order.stage = "transfer_submitted";
  order.submittedAt = now();
  order.blockhash = latest.blockhash;
  order.lastValidBlockHeight = latest.lastValidBlockHeight;
  saveState();
  try {
    await connection.sendRawTransaction(transaction.serialize(), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
  } catch (error) {
    order.error = error.message;
    saveState();
  }
}

async function confirmOrderTransfer(order) {
  const result = await connection.getSignatureStatuses([order.signature], { searchTransactionHistory: true });
  const status = result.value?.[0];
  if (!status) return;
  if (status.err) {
    if (now() - (order.submittedAt || now()) > 120_000) {
      order.stage = "transfer_failed";
      order.error = "Solana transfer failed.";
      saveState();
    }
    return;
  }
  if (["confirmed", "finalized"].includes(status.confirmationStatus)) {
    order.stage = "processing_gp";
    order.confirmedAt = now();
    order.gpReadyAt = now() + GP_PROCESS_DELAY_MS;
    order.error = null;
    saveState();
  }
}

function advanceOrders(current = loadState()) {
  let changed = false;
  for (const order of current.orders) {
    if (order.stage === "processing_gp" && now() >= order.gpReadyAt) {
      order.gpCreditedAt = now();
      order.stage = "collecting_hat";
      changed = true;
    }
  }
  if (changed) saveState();
}

export function confirmHatPurchase(reference) {
  const current = loadState();
  const order = current.orders.find((item) => item.reference === reference);
  if (!order) throw new Error("Wallet order not found.");
  if (order.stage !== "collecting_hat") throw new Error("Wallet order is not awaiting a Santa hat purchase.");
  order.completedAt = now();
  order.stage = "completed";
  saveState();
  return publicOrder(order);
}

async function processOrders() {
  const current = loadState();
  advanceOrders(current);
  for (const order of current.orders) {
    try {
      if (order.stage === "transfer_pending") {
        if (order.nextAttemptAt && now() < order.nextAttemptAt) continue;
        order.attempts = (order.attempts || 0) + 1;
        await sendOrderTransfer(order);
      }
      if (order.stage === "transfer_submitted") {
      if (order.submittedAt && now() - order.submittedAt > 120_000) {
        order.stage = "transfer_failed";
        order.error = "Solana transfer confirmation timed out.";
        saveState();
      } else await confirmOrderTransfer(order);
    }
    } catch (error) {
      order.error = error.message;
      if (order.stage === "transfer_pending") order.nextAttemptAt = now() + 15_000;
      saveState();
    }
  }
}

async function tick() {
  if (watcherBusy) return;
  watcherBusy = true;
  try {
    await pollFunding();
    await processOrders();
  } catch (error) {
    console.error("Local wallet watcher:", error.message);
  } finally {
    watcherBusy = false;
  }
}

export async function startWalletWatcher() {
  if (watcherStarted || !configured() || process.env.SSTR_WALLET_WATCH === "0") return;
  try {
    setupWallets();
    loadState();
    watcherStarted = true;
    console.log(`Local Solana watcher ready for ${devWallet.publicKey.toBase58()}`);
    await tick();
    saveState();
    watcherTimer = setInterval(tick, 2000);
    watcherTimer.unref();
  } catch (error) {
    console.error("Local Solana watcher disabled:", error.message);
  }
}

export function stopWalletWatcher() {
  if (watcherTimer) clearInterval(watcherTimer);
  watcherTimer = null;
  watcherStarted = false;
}

export async function testWalletOrder(order) {
  const current = loadState();
  const targetAccount = order.targetAccount || selectHatAccount(current.orders);
  const id = current.nextId++;
  const createdAt = now();
  current.orders.push({
    ...order,
    id: `local-${id}`,
    reference: `SSTR-${String(id).padStart(4, "0")}`,
    createdAt,
    created_at: iso(createdAt),
    asset: order.asset || "USDC",
    amount: order.amount || "150000000",
    usd: USD_PER_INTERVAL,
    targetAccount,
  });
  saveState();
}

export const walletInternals = {
  tokenDelta,
  solDelta,
  createOrdersFromBalances,
  advanceOrders,
  localParts,
};
export { processOrders };
