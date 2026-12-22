// Historical purchases using existing personal GP. These never debit supplier funds.
const purchases = [
  {id:'ge-20261221-nullclaus-1', account_name:'NullClaus',
   occurred_at:'2026-12-21T12:58:53Z', kind:'hat_acquisition',
   hat_quantity:1, rs3_gp:3561976172, funding:'personal',
   notes:'Grand Exchange purchase on NullClaus with GP from bonds sold on the Grand Exchange.',
   wiki_snapshot:{timestamp:1797854400, avgHighPrice:3561976172, avgLowPrice:null, highPriceVolume:1, lowPriceVolume:0},
   wiki_captured_at:'2026-12-22T16:59:36Z'}
];
const holdings = [
  {id:'gp-nullclaus-held', account_name:'NullClaus',
   occurred_at:'2026-12-21T12:00:00Z', kind:'gp_holding',
   hat_quantity:0, rs3_gp:138000000, funding:'personal',
   notes:'In-game GP held on NullClaus.'}
];
export function personalGpTotal(entries) {
  return entries
    .filter((entry) => entry.funding === "personal" && entry.kind === "hat_acquisition")
    .reduce((sum, entry) => sum + Number(entry.rs3_gp), 0);
}
export function heldGpTotal(entries) {
  return entries
    .filter((entry) => entry.kind === "gp_holding")
    .reduce((sum, entry) => sum + Number(entry.rs3_gp), 0);
}
export function personalLedgerBase() {
  const entries = includePersonalPurchases([]);
  const personalGp = personalGpTotal(entries);
  const heldGp = heldGpTotal(entries);
  const spentGp = entries
    .filter((entry) => entry.kind === "hat_acquisition")
    .reduce((sum, entry) => sum + Number(entry.rs3_gp), 0);
  const hats = entries
    .filter((entry) => entry.kind === "hat_acquisition")
    .reduce((sum, entry) => sum + Number(entry.hat_quantity), 0);
  return {
    account: { displayName: "12gorak1503", game: "RuneScape" },
    summary: {
      hats,
      gp: heldGp,
      personalGp,
      deliveredGp: 0,
      purchasedGp: 0,
      allocatedGp: 0,
      spentGp,
      pendingGp: 0,
      costPerHat: hats ? Math.round(spentGp / hats) : 0,
    },
    orders: [],
    entries,
  };
}
export function includePersonalPurchases(entries) {
  const all = entries.slice();
  for (const item of [...purchases, ...holdings]) {
    const duplicate = item.kind === "gp_holding"
      ? entries.some((entry) => entry.id === item.id || (entry.kind === "gp_holding" && (entry.account_name || "") === item.account_name))
      : entries.some(e => e.id===item.id || (e.kind===item.kind && Number(e.rs3_gp)===item.rs3_gp && Number(e.hat_quantity)===item.hat_quantity && Math.abs(Date.parse(e.occurred_at)-Date.parse(item.occurred_at)) < 60000));
    if (!duplicate) all.push(item);
  }
  return all.sort((a,b)=>Date.parse(b.occurred_at)-Date.parse(a.occurred_at));
}
