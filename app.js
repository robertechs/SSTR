const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
// Registered RuneScape accounts. GP and hats come from recorded deliveries and acquisitions.
const accounts = [["12gorak1503", 0, 0], ["NullClaus", 0, 0], ["Arrowcast508", 0, 0], ["List 2005", 0, 0], ["40 Stone 488", 0, 0], ["Kasp1sijus", 0, 0], ["Clan Flintan", 0, 0]];
const accountAliases = {
  "Wiededwarf952": "12gorak1503",
  "0xmas#0701": "12gorak1503",
  "0xmass": "12gorak1503",
  "NullClaus#6499": "NullClaus",
  "ColdBoot#2211": "Arrowcast508",
};
const resolveAccountName = (name) => accountAliases[name] || name;
const purchases = [];
const sum = (rows, idx) => rows.reduce((total, row) => total + row[idx], 0);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const displayDate = (value) => new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const sol = (lamports) => (Number(lamports) / 1e9).toLocaleString("en-US", { maximumFractionDigits: 9 }) + " SOL";
const num = (n) => n.toLocaleString("en-US");
const gp = (n) => (n >= 1e12 ? (n / 1e12).toFixed(2) + "T" : n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 2 : 0) + "M" : n ? String(n) : "0");
const pct = (a, b, places = 2) => ((a / b) * 100).toFixed(places) + "%";
const sharePct = (count, total = supply) => {
  if (!count || !total) return "0.00%";
  const value = (count / total) * 100;
  if (value >= 0.01) return value.toFixed(2) + "%";
  let places = 3;
  while (places < 6 && Number(value.toFixed(places)) === 0) places += 1;
  return value.toFixed(places) + "%";
};
const signedPct = (value) => {
  const rounded = Number(Number(value).toFixed(2));
  if (!rounded) return "0.00%";
  return (rounded > 0 ? "+" : "") + rounded.toFixed(2) + "%";
};
const supply = 100418,
  goal = 10042;
// Reported inventory includes purchases awaiting ledger details. Avoid counting them twice.
const reportedHats = 3;
let held = reportedHats,
  funds = sum(accounts, 2) * 1e6;
let price = guide.at(-1)[1];
let liveGuide = guide;
let guideReady = false;
const guideLabel = (exact = false) => (guideReady ? (exact ? num(price) : gp(price)) + " gp" : "…");
const ownedSupply = () => num(held) + " of " + num(supply);
let liveSellPrice = 0;
function publishLivePrice(value) {
  const rounded = Math.round(Number(value));
  if (!(rounded > 0)) return;
  liveSellPrice = rounded;
  const hero = $(".hero-price");
  if (hero) hero.textContent = num(rounded) + " gp";
}
function latestMarketPrice(data) {
  const start = data?.start;
  const step = data?.step;
  const latest = data?.latest;
  const rows = (data?.rows || []).map(([t, buy, sell]) => ({ t, buy: buy ?? undefined, sell: sell ?? undefined }));
  if (!rows.length) {
    if (latest?.high > 0 && latest?.low > 0) return (latest.high + latest.low) / 2;
    return latest?.high || latest?.low || 0;
  }
  const trades = new Map(rows.map((row) => [row.t, row]));
  for (const [field, key] of [["high", "buy"], ["low", "sell"]]) {
    const t = latest?.[field + "Time"];
    if (latest?.[field] > 0 && t >= start && !rows.some((r) => r[key] && r.t <= t && t < r.t + step && r.t < rows.at(-1).t)) {
      trades.set(t, { ...trades.get(t), t, [key]: latest[field], trade: true });
    }
  }
  const lastBucket = rows.at(-1);
  if (lastBucket && [...trades.values()].some((p) => p.trade && p.t > lastBucket.t && p.t < lastBucket.t + step &&
      p.buy === lastBucket.buy && p.sell === lastBucket.sell)) trades.delete(lastBucket.t);
  const last = [...trades.values()].sort((a, b) => a.t - b.t).at(-1);
  return last?.buy && last?.sell ? (last.buy + last.sell) / 2 : last?.buy || last?.sell || 0;
}
async function refreshLivePrice() {
  try {
    const response = await fetch("/api/market?range=24h", { cache: "no-store" });
    if (!response.ok) return;
    publishLivePrice(latestMarketPrice(await response.json()));
  } catch {}
}
let ledgerState = {
  summary: { hats: 0, gp: 0, purchasedGp: 0, deliveredGp: 0, allocatedGp: 0, spentGp: 0, pendingGp: 0, costPerHat: 0 },
  orders: [],
  entries: [],
};
let ledgerReady = false;
function refreshLedger() {
  return fetch("/api/ledger", { cache: "no-store" })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      const changed = Boolean(data?.summary && JSON.stringify(data) !== JSON.stringify(ledgerState));
      if (data?.summary) ledgerState = data;
      const firstReady = !ledgerReady && Boolean(data?.summary);
      if (data?.summary) ledgerReady = true;
      if (changed || firstReady) {
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render, { once: true });
        else render(true);
      }
    })
    .catch(() => {});
}
setInterval(() => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
  refreshLedger();
}, 2000);
refreshLedger();
fetch("/api/price", { cache: "no-store" })
  .then((response) => response.ok ? response.json() : null)
  .then((data) => {
    if (data?.guide?.length) {
      liveGuide = data.guide;
      price = liveGuide.at(-1)[1];
      guide.splice(0, guide.length, ...liveGuide);
    }
    guideReady = true;
    if ($("#main").dataset.page === "strategy") {
      itemFacts(Number($('[data-item][aria-pressed="true"]').dataset.item), $("#precision").getAttribute("aria-pressed") === "true");
    } else if (["chart", "about"].includes($("#main").dataset.page)) render(true);
  })
  .catch(() => {
    guideReady = true;
    if ($("#main")?.dataset.page === "strategy") {
      itemFacts(Number($('[data-item][aria-pressed="true"]')?.dataset.item || 0), $("#precision")?.getAttribute("aria-pressed") === "true");
    } else if (["chart", "about"].includes($("#main")?.dataset.page)) render(true);
  });
function applyLedger() {
  const summary = ledgerState.summary;
  for (const row of accounts) { row[1] = 0; row[2] = 0; }
  for (const entry of ledgerState.entries) {
    if (entry.kind !== "hat_acquisition") continue;
    const row = accounts.find(([name]) => name === resolveAccountName(entry.account_name || ledgerState.account?.displayName || accounts[0][0]));
    if (row) row[1] += Number(entry.hat_quantity);
  }
  let assignedGp = 0;
  for (const entry of ledgerState.entries) {
    if (entry.kind !== "gp_holding") continue;
    const row = accounts.find(([name]) => name === resolveAccountName(entry.account_name || ""));
    if (!row) continue;
    row[2] += Number(entry.rs3_gp) / 1e6;
    assignedGp += Number(entry.rs3_gp);
  }
  const localGp = ledgerState.localGpByAccount || {};
  for (const [name, millions] of Object.entries(localGp)) {
    const row = accounts.find(([account]) => account === resolveAccountName(name));
    if (!row) continue;
    row[2] += Number(millions || 0);
    assignedGp += Number(millions || 0) * 1e6;
  }
  accounts[0][2] += Math.max(0, (Number(summary.gp) || 0) - assignedGp) / 1e6;
  purchases.splice(0, purchases.length, ...ledgerState.entries
    .filter((entry) => entry.kind === "hat_acquisition")
    .map((entry) => [new Date(entry.occurred_at).getUTCDate(), 0, Number(entry.hat_quantity), Math.round(Number(entry.rs3_gp) / Number(entry.hat_quantity) / 1e6)]));
}
applyLedger();
let progress = pct(held, goal, held > 0 && held < 6 ? 2 : 1);
let share = sharePct(held, supply);
const glyphs = {
  calendar: "M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM8 3v4m8-4v4M3 10h18M8 14h.1m3.9 0h.1m3.9 0h.1M8 17h.1m3.9 0h.1",
  helmet: "M3 13v-2a9 9 0 0 1 18 0v2l-2 1v5l-5 3v-8l4-2H6l4 2v8l-5-3v-5zM12 2v6",
  hourglass: "M5 3h14M5 21h14M7 3v4c0 2 3 3 5 5s5 3 5 5v4M17 3v4c0 2-3 3-5 5s-5 3-5 5v4M8 18h8",
  exchange: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4",
  treasure: "M3 10V8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v2m-18 0h18v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM7 4v6m10-6v6m-7 0v4h4v-4m-2 4v2",
  receipt: "M5 22V2l3 2 4-2 4 2 3-2v20l-3-2-4 2-4-2zM9 8h6m-6 4h6m-6 4h3",
  target:
    "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  lock: "M5 10h14q2 0 2 2v8q0 1-2 1H5q-2 0-2-1v-8q0-2 2-2zm3 0V7a4 4 0 0 1 8 0v3",
  stack: "m2 7 10-5 10 5-10 5z M2 12l10 5 10-5M2 17l10 5 10-5",
  box: "M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M8 4.5l9 5",
  bank: "M3 9v12h18V9M2 9l3-6h14l3 6zM10 21V12h4v9",
  coins: "M3 6a9 4 0 1 1 18 0 9 4 0 1 1-18 0v12a9 4 0 0 0 18 0V6M3 12a9 4 0 0 0 18 0",
  chart: "M3 3v18h18M6 15l5-6 4 3 6-8",
  tag: "M3 4h9l9 9-8 8-10-10z M8 8h.2",
  users:
    "M12 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M11 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0m4-4q7 4 0 8M16 15q6 0 6 6",
  pie: "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a8 8 0 0 0-8-8",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
};
const icon = (k) =>
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  glyphs[k] +
  '"/></svg>';
const pages = {
  strategy: ["Strategy", "Santa Hat Strategy", "RuneScape · Grand Exchange"],
  chart: ["Chart", "Price History", "Santa hat trades and daily guide prices in gold pieces"],
  supply: ["Supply", "Supply &amp; Ownership", "Santa hats held and estimated supply"],
  accounts: ["Accounts", "Accounts", "Where the hats and gold are held"],
  acquisitions: ["Buys", "Acquisitions", "Recent additions to the collection"],
  orders: ["Orders", "Bond Orders", "Bonds bought from Jagex and sold on the Grand Exchange for GP"],
  about: ["About", "About This Strategy", "How the collection works"],
};
const pageHref = (key, person) => {
  if (key === "strategy") return "/";
  if (key === "acquisitions" && person != null && person !== "") return "/acquisitions/" + encodeURIComponent(person);
  return "/" + key;
};
const green = (v) => '<span class="green">' + v + "</span>";
const gold = (v) => '<span class="gold">' + v + "</span>";
const frame = (heading, content, note = "", cls = "") =>
  '<section class="panel ' +
  cls +
  '">' +
  (heading ? "<h3>" + heading + "</h3>" : "") +
  content +
  (note ? '<p class="note">' + note + "</p>" : "") +
  "</section>";
const facts = (list, n = 4) =>
  '<div class="facts" style="--cols:' +
  n +
  '">' +
  list
    .map(
      ([key, name, value, explanation]) =>
        '<div class="fact">' +
        "<div><div>" +
        icon(key) +
        name +
        "</div><strong>" +
        value +
        "</strong><small>" +
        explanation +
        "</small></div></div>",
    )
    .join("") +
  "</div>";
function table(headers, rows, nums = [], total = null, cls = "") {
  const tr = (row, kind = "td") =>
    "<tr>" +
    row
      .map(
        (v, i) =>
          "<" + kind + ' class="' + (nums.includes(i) ? "number" : "") + '"' + (kind === "td" ? ' data-label="' + escapeHtml(headers[i]) + '"' : "") + ">" + v + "</" + kind + ">",
      )
      .join("") +
    "</tr>";
  return (
    '<div class="tablewrap" tabindex="0"><table class="' +
    cls +
    '"><thead>' +
    tr(headers, "th") +
    "</thead><tbody>" +
    rows.map((r) => tr(r)).join("") +
    "</tbody>" +
    (total ? "<tfoot>" + tr(total) + "</tfoot>" : "") +
    "</table></div>"
  );
}
const tabs = (labels, selected, attr) =>
  '<div class="tabs">' +
  labels
    .map(
      (v, i) =>
        "<button data-" + attr + '="' + i + '" aria-pressed="' + (selected === i) + '">' + v + "</button>",
    )
    .join("") +
  "</div>";
const other = 0;
let unassigned = supply - held - other;

const progressBar = () => `
<div class="progress">
  <div class="progressText"><span>Collection progress</span><div>${green(num(held))} / ${num(goal)} hats <b>${progress}</b></div></div>
  ${meter()}
</div>`;
function meter() {
  return `<div class="track" role="progressbar" aria-label="Hats collected" aria-valuemin="0" aria-valuenow="${held}" aria-valuemax="${goal}"><div style="width:${progress}"></div></div>`;
}
function supplyView() {
  return (
    frame(
      "Supply",
      progressBar() +
        facts([
          ["target", "Collection Goal", num(goal), "10% of estimated supply"],
          ["lock", "Copies Held", green(num(held)), ownedSupply() + " estimated hats"],
          ["box", "Remaining to Goal", num(goal - held), "hats still to collect"],
          ["stack", "Estimated Supply", num(supply), "unofficial total"],
          ["bank", "Outside at Goal", gold(num(supply - goal)), "hats outside the collection"],
          ["users", "Other Collections", num(other), "no external collections tracked"],
          ["pie", "Unattributed", num(unassigned), pct(unassigned, supply, 1) + " of estimated supply"],
          ["coins", "Gold on Hand", gp(funds) + " gp", funds ? "recorded GP available for purchases" : "awaiting a recorded GP delivery"],
        ]),
      "",
      "supply-summary",
    ) +
    frame(
      'Float Walk<div class="switch"><button data-unit="0" aria-pressed="true">Copies</button><button data-unit="1" aria-pressed="false">%</button></div>',
      '<div id="walk"></div>',
      "The " +
        gold(num(unassigned)) +
        " unassigned hats are a calculated remainder. The snapshot does not show how many are listed.",
    ) +
    frame(
      "Concentration",
      table(
        ["Holder group", "Copies", "Share of supply", "Distribution"],
        [
          ['<a href="/accounts">SSTR accounts</a>', num(held), share, bar(held, "green")],
          ["Other collections", num(other), sharePct(other, supply), bar(other, "gold")],
          ["Unattributed", num(unassigned), sharePct(unassigned, supply), bar(unassigned, "silver")],
        ],
        [1, 2],
        ["Estimated supply", num(supply), "100.00%", ""],
        "distribution",
      ),
    ) +
    frame(
      "Collection Milestones",
      milestoneTable(),
      "Milestones track the collection goal for the original red Santa hat.",
    )
  );
}
function bar(count, color) {
  return (
    '<div class="thin"><span class="' + color + '" style="width:' + pct(count, supply) + '"></span></div>'
  );
}
function walk(percent) {
  const value = (n) => (percent ? sharePct(n, supply) : num(n));
  const change = (n) => (!n ? (percent ? "0.00%" : "0") : "−" + value(n));
  $("#walk").innerHTML = table(
    ["Step", "Change", percent ? "Share" : "Copies", "Note"],
    [
      ["Estimated total supply", "—", value(supply), "Unofficial count of red Santa hats"],
      ["Deleted copies", "—", value(supply), "Unknown, no adjustment made"],
      ["Copies on inactive accounts", "—", value(supply), "Unknown, no adjustment made"],
      [
        "Less hats in the collection",
        change(held),
        value(supply - held),
        'Held by <a href="/accounts">SSTR collection accounts</a>',
      ],
      [
        "Less other reported holdings",
        change(other),
        value(unassigned),
        "No external collections are included",
      ],
    ],
    [1, 2],
    ["Unattributed supply", "", green(value(unassigned)), "No identified holder in this snapshot"],
    "walk",
  );
  $$("[data-unit]").forEach((b, i) => {
    b.setAttribute("aria-pressed", i === percent);
    b.onclick = () => walk(i);
  });
}
function milestoneTable() {
  return table(
    ["Milestone", "Hats", "Progress", "Remaining", "Status"],
    [100, 500, 1000, 2500, 5000, goal].map((n, i) => [
      ["First 100", "First 500", "First thousand", "Quarter goal", "Five thousand", "Collection goal"][i],
      num(n),
      pct(Math.min(held, n), n, 1),
      num(Math.max(0, n - held)),
      n <= held ? green("Reached") : "Upcoming",
    ]),
    [1, 2, 3],
  );
}
let rowTotal = purchases.reduce((s, r) => s + r[2] * r[3], 0);
const accountLink = (i) => '<a href="/acquisitions?account=' + i + '">' + accounts[i][0] + "</a>";
const memberTipText = "Paid membership";
const memberBadge =
  '<span class="member-badge" tabindex="0" aria-label="' +
  memberTipText +
  '"><img class="member-icon" src="/assets/member-icon.png?v=1" alt="" width="20" height="18"></span>';
const accountLabel = (name) =>
  '<span class="account-name">' + escapeHtml(name) + memberBadge + "</span>";
function memberTip() {
  let tip = $("#member-tip");
  if (!tip) {
    tip = document.createElement("div");
    tip.id = "member-tip";
    tip.className = "member-tip";
    tip.hidden = true;
    document.body.appendChild(tip);
  }
  return tip;
}
function showMemberTip(badge) {
  const tip = memberTip();
  tip.textContent = memberTipText;
  tip.hidden = false;
  const rect = badge.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  let left = rect.right + 8;
  let top = rect.top + rect.height / 2 - tipRect.height / 2;
  if (left + tipRect.width > window.innerWidth - 8) left = rect.left - tipRect.width - 8;
  left = Math.max(8, left);
  top = Math.max(8, Math.min(top, window.innerHeight - tipRect.height - 8));
  tip.style.left = left + "px";
  tip.style.top = top + "px";
}
function hideMemberTip() {
  const tip = $("#member-tip");
  if (tip) tip.hidden = true;
}
document.addEventListener("pointerover", (event) => {
  const badge = event.target.closest(".member-badge");
  if (badge) showMemberTip(badge);
});
document.addEventListener("pointerout", (event) => {
  const badge = event.target.closest(".member-badge");
  if (badge && !badge.contains(event.relatedTarget)) hideMemberTip();
});
document.addEventListener("focusin", (event) => {
  const badge = event.target.closest(".member-badge");
  if (badge) showMemberTip(badge);
});
document.addEventListener("focusout", (event) => {
  if (event.target.closest?.(".member-badge")) hideMemberTip();
});
window.addEventListener("scroll", hideMemberTip, true);
function accountView() {
  const pending = held - sum(accounts, 1);
  return (
    frame(
      "",
      facts([
        ["users", "Registered accounts", num(accounts.length), "registered collection accounts"],
        ["lock", "Copies Held", green(num(held)), held ? "Santa hats bought so far" : "no hat acquisitions recorded yet"],
        ["coins", "Gold on Hand", gp(funds) + " gp", "GP available to buy hats"],
        ["target", "Collection progress", progress, num(goal - held) + " hats remaining"],
        ["box", "Other Collections", num(other), "no external holdings tracked"],
        ["pie", "Estimated Supply", num(supply), "unofficial estimate"],
      ]),
    ) +
    frame(
      "Collection Accounts",
      table(
        ["RuneScape display name", "GP", "Santa hats", "Estimated supply share", "Status"],
        accounts.map(([name, hats, millions]) => [
          accountLabel(name),
          gp(millions * 1e6) + " gp",
          num(hats),
          sharePct(hats, supply),
          hats ? green("Holding " + num(hats) + (Number(hats) === 1 ? " hat" : " hats")) : gold("No hats yet"),
        ]),
        [1, 2, 3],
      ),
      pending ? num(pending) + (pending === 1 ? " reported hat is" : " reported hats are") + " awaiting account details."
        : "Balances are updated by the agent after every trade.",
    )
  );
}
function filterAccounts() {}
const hatPurchases = () => ledgerState.entries.filter((entry) => entry.kind === "hat_acquisition");
const purchaseAccount = (entry) => resolveAccountName(entry.account_name || ledgerState.account?.displayName || accounts[0][0]);
const purchaseTotalGp = (entry) => {
  const exact = Number(entry.exact_price_gp);
  return Number.isSafeInteger(exact) && exact > 0 ? exact : Number(entry.rs3_gp);
};
const purchaseHasProof = (entry) => Boolean(entry.wiki_snapshot || entry.proof_media_url);
const purchaseProof = (entry) =>
  purchaseHasProof(entry)
    ? '<a href="/acquisitions/' + encodeURIComponent(entry.id) + '">Verify ↗</a>'
    : '<span class="silver">Self-reported</span>';
const acquisitionRows = (entries) =>
  entries.map((entry) => [
    displayDate(entry.traded_at_utc || entry.occurred_at),
    accountLabel(purchaseAccount(entry)),
    num(Number(entry.hat_quantity)),
    num(purchaseTotalGp(entry)) + " gp",
    purchaseProof(entry),
  ]);
function buysView() {
  const entries = hatPurchases();
  const hatCount = Number(ledgerState.summary.hats) || sum(purchases, 2);
  const spentGp = Number(ledgerState.summary.spentGp) || rowTotal * 1e6;
  const averagePrice = Number(ledgerState.summary.costPerHat) || costPerHat;
  return (
    frame(
      "",
      facts([
        ["box", "Copies in This Log", hatCount, "recorded Santa hat acquisitions"],
        ["coins", "Total Recorded", gp(spentGp) + " gp", "actual GP paid for hats"],
        ["tag", "Average Price", num(averagePrice) + " gp", "calculated from recorded purchases"],
        ["users", "Registered accounts", num(accounts.length), "collection RuneScape display names"],
      ]),
    ) +
    frame(
      "Acquisitions",
      entries.length ? table(
        ["Date (UTC)", "Account", "Hats", "Total paid", "Proof"],
        acquisitionRows(entries),
        [2, 3],
        null,
        "acquisitions",
      ) : "",
    )
  );
}
function wikiHourPrice(snapshot) {
  if (!snapshot) return 0;
  if (snapshot.avgHighPrice > 0) return snapshot.avgHighPrice;
  if (snapshot.avgLowPrice > 0) return snapshot.avgLowPrice;
  return 0;
}
function wikiHourVolume(snapshot) {
  if (!snapshot) return 0;
  return Number(snapshot.highPriceVolume || 0) + Number(snapshot.lowPriceVolume || 0);
}
function knownProof(id) {
  return hatPurchases().some((entry) => String(entry.id) === String(id));
}
function proofView(id) {
  const entry = hatPurchases().find((item) => String(item.id) === String(id));
  if (!entry) return "";
  const snapshot = entry.wiki_snapshot;
  const hats = Number(entry.hat_quantity) || 1;
  const total = purchaseTotalGp(entry);
  const unit = total / hats;
  const wikiPrice = wikiHourPrice(snapshot);
  const volume = wikiHourVolume(snapshot);
  const matches = Boolean(snapshot && wikiPrice && (unit === wikiPrice || total === wikiPrice));
  const perHat = Array.isArray(entry.per_hat_prices) && entry.per_hat_prices.length
    ? entry.per_hat_prices.map((price) => num(Number(price)) + " gp").join(", ")
    : "";
  const rows = [
    ["Account", accountLabel(purchaseAccount(entry))],
    ["Time (UTC)", displayDate(entry.traded_at_utc || entry.occurred_at)],
    ["Hats", num(hats)],
    ["Exact price", num(total) + " gp"],
  ];
  if (perHat) rows.push(["Per-hat prices", perHat]);
  if (entry.proof_media_url) {
    rows.push(["Proof media", '<a href="' + escapeHtml(entry.proof_media_url) + '" target="_blank" rel="noopener">Open proof ↗</a>']);
  }
  if (snapshot) {
    rows.push(
      ["Wiki hour (UTC)", displayDate(snapshot.timestamp * 1000)],
      ["Wiki price", wikiPrice ? num(wikiPrice) + " gp" : "—"],
      ["Wiki volume", num(volume)],
      ["Snapshot captured", entry.wiki_captured_at ? displayDate(entry.wiki_captured_at) : "—"],
    );
  }
  return (
    frame(
      "Purchase proof",
      table(["Field", "Value"], rows, [], null, "proof") +
        '<div class="proof-copy">' +
        (matches ? "<p>" + green("Matches Wiki data") + "</p>" : "") +
        (snapshot && volume > 1 ? "<p>The Wiki price is an average.</p>" : "") +
        '<p><a href="https://prices.runescape.wiki/rs/item/1050" target="_blank" rel="noopener">Live Wiki prices</a></p>' +
        "<p>The Wiki confirms a sale at this price and time.</p>" +
        "</div>",
    )
  );
}
function setupBuys() {}
const tokenCa = "6roJuwpYH814rXR3igX3sfGruKh29URbXQdYpmyPpump";
const wiki = "https://runescape.wiki/w/Santa_hat";
const exchangeWiki = "https://runescape.wiki/w/Exchange:Santa_hat";
const source = "https://secure.runescape.com/m=itemdb_rs/api/graph/1050.json";
const out = (url, label) => '<a target="_blank" rel="noopener" href="' + url + '">' + label + "</a>";

let costPerHat = purchases.length ? Math.round((rowTotal * 1e6) / sum(purchases, 2)) : 0;
function strategyView() {
  return `<section class="panel hero-story">
    <img src="/assets/santa-hat-head.png?v=5" alt="RuneScape character wearing a Santa hat" width="179" height="268">
    <div class="hero-story-copy">
      <p>RuneScape made the Santa hat a memestock. We made it a tradeable asset.</p>
      <p>A couple days ago <a href="#hero-video" class="story-video">@RuneScape created a memestock in their game</a> for the Santa hat. Today we turned that memestock into an actual tradeable asset in game.</p>
      <p>Hats currently sell for <a class="hero-price-link" href="${exchangeWiki}" target="_blank" rel="noopener"><strong class="hero-price">${liveSellPrice ? num(liveSellPrice) + " gp" : "…"}</strong></a> on the Grand Exchange. Every hat we buy is one fewer for anyone else, and the buy limit of 2 keeps the offer book thin.</p>
      <p>Our plan is to own all the hats, creating a supply shock that could send the Santa Hat into a spike during Christmas.</p>
    </div>
    <div class="hero-video" id="hero-video">
      <iframe src="https://www.youtube-nocookie.com/embed/f7aDZ2q0Pto?rel=0&amp;modestbranding=1&amp;playsinline=1" title="RuneScape Santa hat video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>
    </div>
    <button type="button" class="ca-holder" data-ca="${tokenCa}" title="Copy Solana contract address" aria-label="${tokenCa ? "Copy Solana contract address" : "Solana contract address, not live yet"}"><span>CA:</span><strong>${tokenCa || "••••••••••••••••••••••••••••••••••••••••••••"}</strong><em>${tokenCa ? "Copy" : "Soon"}</em></button>
  </section>
  <section class="collection panel" aria-label="Santa hat collection progress">
    <div class="tally">
      <div class="label">Collection progress</div>
      <div class="quantity"><strong>${num(held)}</strong><span>/</span> ${num(goal)} hats <b>${progress}</b></div>
      ${meter()}
      <div class="caption"><span>${green(ownedSupply())} estimated supply</span><span>${gold(num(goal - held))} hats to go</span></div>
      <div class="tally-links">
        <a href="/supply" class="more">View supply <span>→</span></a>
        <a class="last-added" href="/acquisitions">
          <i class="sprite hat" aria-hidden="true"></i> <strong>View acquisitions →</strong>
        </a>
      </div>
    </div>
  </section>
  <section class="panel inventory">
    <div class="inventory-head">
    ${tabs(["Strategy", "Item Info"], 0, "item")}
    <button id="precision" aria-pressed="false" title="Switch between short and exact amounts">Show exact GP</button>
    </div>
    <div id="itemFacts"></div>
  </section>
  ${chartBox()}${activity()}`;
}
function activity() {
  const entries = ledgerState.entries.filter((entry) => entry.kind === "hat_acquisition").slice(0, 5);
  return frame(
    'Recent Acquisitions<a class="more" href="/acquisitions">View all →</a>',
    entries.length ? table(
      ["Date (UTC)", "Account", "Hats", "Total paid", "Proof"],
      acquisitionRows(entries),
      [2, 3],
      null,
      "acquisitions",
    ) : '<div class="empty">No recorded hat purchases yet.</div>',
    "The agent records GP purchases, delivery and hat acquisitions here as they complete.",
    "activity",
  );
}
function itemFacts(mode, exact = false) {
  const amount = (value) => (exact ? num(value) : gp(value)) + " gp";
  const guideAmount = guideReady ? amount(price) : "…";
  const collectionValue = guideReady ? amount(held * price) : "…";
  // Price unlogged hats at the recorded average without changing the purchase ledger.
  const recordedHats = Number(ledgerState.summary.hats);
  const recordedSpend = Number(ledgerState.summary.spentGp);
  const estimating = held > recordedHats;
  const totalSpend = estimating && recordedHats > 0
    ? Math.round(held * recordedSpend / recordedHats)
    : recordedSpend;
  const cards = mode
    ? [
        ["hat", "Item ID", "1050", "Santa hat", "about"],
        ["calendar", "Released", "25 Dec 2002", "Christmas event", "about"],
        ["helmet", "Equipment", "Head slot", "Free to play", "about"],
        ["hourglass", "Category", "Discontinued", "Original red hat", "supply"],
        ["chart", "Guide Price", guideAmount, "Latest official guide", "chart"],
        ["exchange", "Tradeable", "Yes", "Grand Exchange", "chart"],
        ["stack", "Estimated Supply", num(supply), "Unofficial count", "supply"],
        ["treasure", "Collection Value", collectionValue, "At guide price", "accounts"],
      ]
    : [
        ["hat", "Hats Acquired", green(num(held)), "Reported total", "accounts"],
        ["chart", "Guide Price", gold(guideAmount), "Per Santa hat", "chart"],
        ["coins", "GP Reserve", amount(funds), "Gold on hand", "accounts"],
        ["treasure", "Collection Value", collectionValue, "At guide price", "accounts"],
        ["stack", "Supply Owned", green(ownedSupply()), "estimated hats held", "supply"],
        ["tag", "Avg. Cost per Hat", amount(costPerHat), "Recorded purchases", "acquisitions"],
        ["receipt", estimating ? "Est. Total Spent" : "Total Spent",
          estimating && !recordedHats ? "…" : amount(totalSpend),
          estimating ? num(held) + " × avg. cost per hat" : "Recorded purchases", "acquisitions"],
        ["users", "Accounts", num(accounts.length), "Registered characters", "accounts"],
      ];
  const cardIcon = (name) =>
    name === "hat"
      ? `<i class="sprite ${name}" aria-hidden="true"></i>`
      : `<span class="sprite metric-symbol ${name}">${icon(name)}</span>`;
  const box = $("#itemFacts");
  box.classList.toggle("precise", exact);
  box.innerHTML = cards
    .map(
      ([image, label, value, sub, route]) => `<a class="metric" data-stat="${image}" href="${pageHref(route)}">
    <div><span>${cardIcon(image)}${label}</span><strong>${value}</strong><small>${sub}</small></div>
  </a>`,
    )
    .join("");
  const toggle = $("#precision");
  toggle.textContent = exact ? "Show short GP" : "Show exact GP";
  toggle.setAttribute("aria-pressed", exact);
  toggle.onclick = () => itemFacts(mode, !exact);
  $$("[data-item]").forEach((b, i) => {
    b.setAttribute("aria-pressed", mode === i);
    b.onclick = () => itemFacts(i, exact);
  });
}
const marketRanges = ["6h", "24h", "7d", "30d", "6m", "1y"];
let activeRange = "7d";
const marketCache = new Map();
let stopChart;
refreshLivePrice();
setInterval(() => {
  if (document.hidden) return;
  refreshLivePrice();
}, 30000);

function chartBox() {
  const buttons = marketRanges
    .map(
      (range) =>
        `<button data-range="${range}" aria-pressed="${activeRange === range}">${range.toUpperCase()}</button>`,
    )
    .join("");
  return frame(
    `Grand Exchange · Santa hat<div class="ranges" role="group" aria-label="History range">${buttons}</div>`,
    `<div class="summary" id="market-summary" role="status">Loading Santa hat trades…</div>
     <div class="graph" tabindex="0" aria-label="Santa hat prices in GP. Use the arrow keys to inspect observations.">
       <svg id="plot" aria-hidden="true"></svg>
       <div class="tip" hidden role="status"></div>
     </div>
     <div class="market-footer">
       <div class="market-legend" title="Midpoint of instant buy and sell averages, or the available side when only one is reported."></div>
       <div class="market-source"></div>
     </div>`,
    "",
    "market-panel",
  );
}
function chartView() {
  return (
    chartBox() +
    frame(
      "Daily Guide Prices",
      guideReady
        ? table(
            ["Period", "Guide price", "Change to latest"],
            [7, 14, 30, 90].map((days) => {
              const cutoff = Date.parse(guide.at(-1)[0]) - days * 86400000;
              const p = guide.findLast(([d]) => Date.parse(d) <= cutoff);
              if (!p) return [days + " days ago", "Unavailable", "—"];
              return [p[0], num(p[1]) + " gp", ((price / p[1] - 1) * 100).toFixed(2) + "%"];
            }),
            [1, 2],
          )
        : '<div class="empty">Loading guide prices…</div>',
      "The Grand Exchange guide is a daily reference. Individual acquisition prices may differ.",
    )
  );
}
function isFeePreview() {
  return ["/", "/orders", "/orders/"].includes(location.pathname)
    && new URLSearchParams(location.search).has("secretexample");
}

let feeFeed = { enabled: false, orders: [] };
let feeBusy = false, feeError = false, feeCheckedAt = null, feeProblem = "";
async function refreshFees() {
  if (feeBusy || $("#main")?.dataset.page !== "orders" || document.hidden) return;
  feeBusy = true;
  const preview = isFeePreview();
  const check = $(".fee-check");
  if (check) check.disabled = true;
  feeProblem = "";
  const previousError = feeError;
  let changed = false;
  try {
    const response = await fetch(preview ? "/api/fee-orders?check=1" : "/api/fee-orders", {
      signal: AbortSignal.timeout(6000), cache: "no-store",
    });
    const next = await response.json();
    if (!response.ok || typeof next.enabled !== "boolean" || !Array.isArray(next.orders)) {
      feeProblem = next.reason;
      throw Error();
    }
    changed = JSON.stringify(next) !== JSON.stringify(feeFeed);
    feeFeed = next;
    feeError = false;
  } catch {
    feeError = true;
  } finally {
    feeBusy = false;
    feeCheckedAt = new Date();
    const button = $(".fee-check");
    if (button) button.disabled = false;
  }
  const status = $(".fee-connection");
  if (status) status.innerHTML = feeConnection();
  const section = $(".live-orders");
  if (section && !isFeePreview() && (changed || previousError !== feeError)) section.outerHTML = liveOrders();
}
setInterval(refreshFees, 5000);
document.addEventListener("visibilitychange", refreshFees);

function feeConnection() {
  const connected = feeCheckedAt && !feeError && feeFeed.enabled;
  const label = !feeCheckedAt ? "Checking…" : feeError ? "Read failed" : connected ? "Connected" : "Not configured";
  const issues = {
    settings: "Check both public Supabase variables in Vercel and redeploy.",
    access: "Check the publishable key and SELECT access to sstr_fee_feed.",
    table: "Check that sstr_fee_feed exists in this Supabase project.",
  };
  const count = feeFeed.orders.length;
  const description = !feeCheckedAt ? "Reading the live fee feed…" :
    feeError ? issues[feeProblem] || "Could not read the public fee feed. Retrying in 5 seconds." :
    connected ? "Read sstr_fee_feed successfully · " + count + (count === 1 ? " live order returned" : " live orders returned") :
    "Set the Supabase URL and publishable key in Vercel Production, then redeploy.";
  return '<strong class="' + (connected ? 'is-online' : feeCheckedAt ? 'is-offline' : '') + '">Supabase · ' + label +
    '</strong><span>' + description + '</span>' +
    (feeCheckedAt ? '<small>Last check ' + feeCheckedAt.toLocaleTimeString("en-GB") + ' · Every 5s</small>' : "");
}

// Browser-only fixtures. They never enter feeFeed, the ledger or the database.
const previewOrders = [
  ["funded", 4481275620], ["sending", 4647253000], ["ready", 4350800000], ["claiming", null],
  ["funded", 8712482000], ["transfer_review", 4594310000], ["claim_review", null],
  ["transfer_failed", 5217691000], ["claim_failed", null],
].map(([stage, amount], index) => ({
  id: "demo-" + index, reference: "DEMO · SSTR-" + String(9 - index).padStart(4, "0"),
  stage: "fee_" + stage, amount, demo: true,
}));
const previewFilters = {
  All: () => true,
  "In progress": order => ["fee_claiming","fee_ready","fee_sending"].includes(order.stage),
  Confirmed: order => order.stage === "fee_funded",
  Review: order => /_(failed|review)$/.test(order.stage),
  Empty: () => false,
};
let previewFilter = "All";
function previewCards() {
  const rows = previewOrders.filter(previewFilters[previewFilter]);
  return rows.length ? '<div class="wallet-orders">' + rows.map(walletOrderCard).join("") + '</div>'
    : '<div class="empty wallet-empty"><span class="wallet-loader"></span><p>Waiting for the next fee conversion</p>' +
      '<small>At $252 or more in creator fees, the full SOL claim goes to a new wallet. The link shows the funding transfer.</small></div>';
}
function feePreview() {
  const buttons = Object.keys(previewFilters).map(name =>
    '<button type="button" class="btn" data-fee-filter="' + name + '" aria-pressed="' + (name === previewFilter) + '">' + name + '</button>').join("");
  return '<section class="panel fee-preview-status"><div class="fee-connection" role="status">' + feeConnection() + '</div>' +
    '<div class="fee-actions"><button type="button" class="btn fee-check">Check now</button><a class="btn" href="/orders">Exit preview</a></div>' +
    '<p>This checks the website’s read access only. Run <code>npm run fees:check</code> on your Mac to check the worker setup.</p></section>' +
    frame("Live Fee Conversion", '<div class="fee-fixtures"><p>Demo orders only. No funds move and no rows are saved.</p>' +
      '<div class="fee-actions" role="group" aria-label="Filter examples">' + buttons + '</div></div>' +
      '<div id="fee-examples">' + previewCards() + '</div>', "", "live-orders");
}
document.addEventListener("click", event => {
  if (!isFeePreview()) return;
  if (event.target.closest(".fee-check")) refreshFees();
  const filter = event.target.closest("[data-fee-filter]");
  if (!filter) return;
  previewFilter = filter.dataset.feeFilter;
  for (const button of $$("[data-fee-filter]")) button.setAttribute("aria-pressed", String(button === filter));
  $("#fee-examples").innerHTML = previewCards();
});

const walletStages = {
  fee_claiming: ["Claiming creator fees", "Waiting for Solana finality"],
  fee_ready: ["Funding transfer", "Preparing the Solana transfer"],
  fee_sending: ["Sending funds", "Waiting for Solana finality"],
  fee_funded: ["Transfer confirmed", "Creator fees sent to a new wallet"],
  fee_claim_failed: ["Claim unsuccessful", "No funds transferred"],
  fee_transfer_failed: ["Transfer failed", "Awaiting review"],
  fee_claim_review: ["Checking claim", "Waiting for transaction history"],
  fee_transfer_review: ["Checking transfer", "Waiting for transaction history"],
  transfer_pending: ["Funding transfer", "Preparing the Solana transfer"],
  transfer_submitted: ["Sending funds", "Dev wallet → bond purchase"],
  transfer_failed: ["Transfer failed", "Waiting for wallet retry"],
  processing_gp: ["SSTR agent processing", "Buying bonds from Jagex"],
  collecting_hat: ["Purchasing 2002 Santa hat", "Selling bonds on the Grand Exchange, then buying the hat"],
  completed: ["Santa hat collected", "Listed on the Buys page"],
};
function walletOrderCard(order) {
  const stage = walletStages[order.stage] || walletStages.transfer_pending;
  const fee = order.stage.startsWith("fee_");
  const done = order.stage === "completed" || order.stage === "fee_funded";
  const amount = fee && order.amount ? (order.amount / 1e9).toLocaleString("en-US", { maximumFractionDigits: 9 }) + " SOL" : "";
  const failed = order.stage.endsWith("_failed") || order.stage.endsWith("_review");
  return `<article class="wallet-order${done ? " is-complete" : ""}${failed ? " is-failed" : ""}" data-wallet-order="${escapeHtml(order.id)}" data-stage="${escapeHtml(order.stage)}">
    <div class="wallet-order-head"><span class="wallet-ref">${escapeHtml(order.reference)}</span><strong>Bonds → GP → Santa hat</strong></div>
    <div class="wallet-route"><span>Dev fees</span><i></i><span>${fee ? "Funding wallet" : "Jagex bonds"}</span></div>
    <div class="wallet-process"><div class="wallet-line"><span class="wallet-node is-done"></span><b></b><span class="wallet-loader"></span><b></b><span class="wallet-node${done ? " is-done" : ""}"></span></div>
      <strong class="wallet-stage-title">${stage[0]}</strong><p>${stage[1]}</p>
      <span class="wallet-countdown">${fee ? amount : order.stage === "collecting_hat" ? "Waiting for purchase confirmation" : done && order.targetAccount ? "1 hat → " + escapeHtml(order.targetAccount) : ""}</span>
    </div>
    <div class="wallet-order-foot"><span>${fee && done ? "Transfer confirmed" : failed ? "Awaiting review" : order.transactionSignature ? "Transfer submitted" : "Awaiting transfer"}</span>${order.demo && done ? '<span class="fee-example-link" title="Example only. No transaction was sent.">View on Solscan ↗</span>' : order.transactionSignature ? '<a href="https://solscan.io/tx/' + encodeURIComponent(order.transactionSignature) + '" target="_blank" rel="noopener">View on Solscan ↗</a>' : ""}</div>
  </article>`;
}
const BOND_GP = 136_140_931;
const BOND_USD = 9.99;
const HAT_GP = 3_561_976_172;
const bondsForGp = (amount) => Math.ceil(amount / BOND_GP);
function bondRate() {
  const bondsForInterval = bondsForGp(3_700_000_000);
  return (
    '<div class="bond-rate">' +
      "<div><small>Bond conversion rate</small><strong>1 bond = " + num(BOND_GP) + " gp</strong><span>$" + BOND_USD.toFixed(2) + " from Jagex · 3.7B gp = " + bondsForInterval + " bonds</span></div>" +
      '<p>Grand Exchange guide · ' +
        out("https://www.thecodexrs.com/ge-prices/bond", "The Codex") + " · " +
        out("https://osrsbonds.com/rs3-bond-price/", "osrsbonds") + " · " +
        out("https://runescape.wiki/w/Bond", "RuneScape Wiki") +
      "</p>" +
    "</div>"
  );
}
function liveOrders() {
  const orders = [...feeFeed.orders, ...ledgerState.orders.filter(order => order.local)];
  const warning = feeError ? '<p class="note" role="status">Fee history unavailable. Retrying…</p>' : "";
  const detail = "At $252 or more in creator fees, the full SOL claim goes to a new wallet. The link shows the funding transfer.";
  const content = orders.length
    ? '<div class="wallet-orders">' + orders.map(walletOrderCard).join("") + '</div><p class="note wallet-note">' + detail + '</p>'
    : '<div class="empty wallet-empty"><span class="wallet-loader"></span><p>' +
      (feeFeed.enabled ? "Waiting for the next fee conversion" : "No fee conversions yet") +
      '</p><small>' + detail + '</small></div>';
  return frame("Live Fee Conversion", warning + content, "", "live-orders");
}
function ordersView() {
  if (isFeePreview()) return feePreview();
  const hatBonds = bondsForGp(Math.max(0, HAT_GP - funds));
  return (
    frame(
      "Bond Summary",
      facts([
        ["box", "Bonds for one hat", String(hatBonds), "about $" + Math.round(hatBonds * BOND_USD) + " from Jagex"],
        ["coins", "GP already held", gp(funds) + " gp", "counted before buying bonds"],
        ["target", "Santa hat price", "3.56B gp", "recorded collection purchase"],
        ["lock", "Grand Exchange tax", "0%", "bonds keep the full sale price"],
      ]) + bondRate(),
      "Creator fees fund the bond strategy. Live Fee Conversion tracks SOL transfers. The collection ledger records purchases separately.",
    ) +
    liveOrders()
  );
}
function aboutView() {
  const spent = ledgerState.summary.spentGp;
  const remaining = goal - held;
  const position = held
    ? `${num(held)} ${held === 1 ? "hat" : "hats"} reported in the collection. Recorded purchases total ${gp(spent)} gp. That is ${progress} of the ${num(goal)} target and ${ownedSupply()} estimated hats. Finishing needs another ${num(remaining)} ${remaining === 1 ? "hat" : "hats"}.`
    : `No hats have been secured yet. The campaign needs ${num(goal)} hats to reach its target, ${pct(goal, supply)} of the estimated supply. Recorded GP ready for purchases: ${gp(funds)} gp.`;
  return frame(
    "About This Strategy",
    '<div class="strategy-copy">' +
      '<section><h4>How it works</h4><ol class="strategy-steps">' +
        '<li><strong>Fees accumulate.</strong><p>Trading fees collect in the dev wallet instead of being distributed.</p></li>' +
        '<li><strong>Fees buy aged accounts and bonds.</strong><p>Fees are automatically sent from the dev wallet, then swapped into buying aged accounts and Jagex bonds.</p></li>' +
        '<li><strong>Automation runs in game.</strong><p>Those aged accounts and bonds are then used in automation in the game.</p></li>' +
        '<li><strong>The agent converts bonds to gp.</strong><p>The agent converts the bonds to gp on the Grand Exchange. Bond sales keep the full price because bonds are exempt from the 2% GE tax.</p></li>' +
        '<li><strong>The agent acquires the hat.</strong><p>The agent uses that gp to acquire the 2002 Santa hat. The Buys page lists recorded purchases.</p></li>' +
        '<li><strong>Every cleared offer raises the floor.</strong><p>Taking the cheapest hat makes the next one the buy price. The latest official guide is ' + (guideReady ? num(price) + " gp" : "…") + '; recorded purchases set our average cost.</p></li>' +
        '<li><strong>Held hats relist high.</strong><p>With ' + num(goal) + ' hats held, only ' + num(supply - goal) + ' of all Santa hats would be left in other hands.</p></li>' +
      '</ol></section>' +
      '<section><h4>Why this item</h4><p>Santa hat is a discontinued holiday rare, released 2002-12-25. Jagex does not make new ones. The Grand Exchange moves about 16 a day, the buy limit is 2, and Alchemy pays 96 gp. The hat is worth what the next buyer will offer, and there are very few of those.</p></section>' +
      '<section><h4>Position to date</h4><p>' + position + ' The campaign opened after RuneScape made the Santa hat a memestock.</p></section>' +
      '<section><h4>Examine</h4><p>It\'s a Santa hat. A discontinued holiday rare, and now RuneScape\'s own memestock. No new Santa hats enter the game.</p></section>' +
      '<section class="identifiers"><h4>Identifiers</h4><p>Item ID: <strong>1050</strong> · ' + out(exchangeWiki, "Grand Exchange prices") + ' · ' + out(wiki, "RuneScape Wiki") + '</p></section>' +
    '</div>',
  ) + frame(
    "The Numbers, Plainly",
    table(
      ["Measure", "Figure", "Basis"],
      [
        ["Target supply", num(goal), "our stated goal"],
        ["Copies held", num(held), "reported inventory"],
        ["Progress to target", progress, "derived"],
        ["Active float", num(supply), "our estimate, not official"],
        ["Share of supply held", ownedSupply(), "derived"],
        ["Guide price", guideReady ? num(price) + " gp" : "…", "official Grand Exchange guide"],
        ["Our average cost", num(costPerHat) + " gp", held ? "volume weighted" : "no purchases yet"],
        ["Total deployed", gp(spent) + " gp", "derived"],
        ["Stack at market", guideReady ? gp(held * price) + " gp" : "…", "held copies at guide price"],
        ["Cost to finish", guideReady ? gp(remaining * price) + " gp" : "…", "remaining hats at guide price"],
      ],
      [1],
    ),
    'Guide price comes from the <a href="/chart">Grand Exchange</a>. Spending and average cost come from <a href="/acquisitions">our buys</a>. Supply and trading volume are estimates.',
  );
}

const views = {
  strategy: strategyView,
  supply: supplyView,
  chart: chartView,
  accounts: accountView,
  acquisitions: buysView,
  orders: ordersView,
  about: aboutView,
};

const routeAliases = { hoards: "accounts", watchlist: "supply", strategy: "strategy" };
let sectionKey = "";
let sectionAccount = null;
function proofIdFromPath() {
  const parts = location.pathname.split("/").filter(Boolean);
  return parts[0] === "acquisitions" && parts[1] ? decodeURIComponent(parts[1]) : "";
}
function isInPageHash(hash = location.hash) {
  return hash === "#main" || hash === "#hero-video";
}
function normalizeRoute(key, account) {
  const mapped = routeAliases[key] || key || "strategy";
  if (mapped === "item" || Object.hasOwn(pages, mapped)) return { key: mapped, account: account ?? null };
  return { key: "strategy", account: null };
}
function sectionState(key, account) {
  return { key, account: account ?? null };
}
function readLocationSection() {
  if (isFeePreview()) return { key: "orders", account: null };
  const hashRoute = location.hash && !isInPageHash() ? location.hash.slice(1) : "";
  if (hashRoute) {
    const [key, person] = hashRoute.split("/");
    return normalizeRoute(key, person ?? null);
  }
  const proofId = proofIdFromPath();
  if (proofId) return { key: "acquisitions", account: proofId };
  const part = location.pathname.split("/").filter(Boolean)[0] || "strategy";
  const account = part === "acquisitions" ? new URLSearchParams(location.search).get("account") : null;
  const parsed = normalizeRoute(part, account);
  if (parsed.key === "strategy" && history.state?.key) return normalizeRoute(history.state.key, history.state.account ?? null);
  return parsed;
}
function currentSection() {
  if (!sectionKey) {
    const parsed = readLocationSection();
    sectionKey = parsed.key;
    sectionAccount = parsed.account;
  }
  return { key: sectionKey, account: sectionAccount };
}
function looksLikeProofId(value) {
  return Boolean(value) && !/^\d+$/.test(String(value));
}
function canonicalHref(key, account) {
  if (key === "acquisitions" && looksLikeProofId(account) && knownProof(account)) {
    return "/acquisitions/" + encodeURIComponent(account);
  }
  return "/";
}
function syncAddress() {
  if (location.protocol === "file:") return;
  const { key, account } = currentSection();
  if (key === "orders" && isFeePreview()) return;
  const next = canonicalHref(key, account);
  const current = location.pathname + location.search;
  if (current === next && (!location.hash || isInPageHash())) {
    if (!history.state?.key) history.replaceState(sectionState(key, account), "", next);
    return;
  }
  history.replaceState(sectionState(key, account), "", next);
}
function appHref(url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/hoards") return "/accounts";
  if (path === "/watchlist") return "/supply";
  if (path === "/strategy") return "/";
  return path + url.search;
}
function isAppUrl(url) {
  if (url.origin !== location.origin) return false;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/" || path === "/item" || path === "/hoards" || path === "/watchlist" || path === "/strategy") return true;
  if (/^\/acquisitions\/[A-Za-z0-9._-]+$/.test(path)) return true;
  return Object.hasOwn(pages, path.slice(1));
}
function render(refresh = false) {
  stopChart?.();
  stopChart = null;
  const previousScroll = window.scrollY;
  const previousMode = $('[data-item][aria-pressed="true"]')?.dataset.item;
  const exact = $("#precision")?.getAttribute("aria-pressed") === "true";
  const keptVideo = refresh ? $(".hero-video") : null;
  applyLedger();
  const status = $("#ledger-status");
  if (status) status.textContent = ledgerState.summary.hats || ledgerState.orders.length ? "· Updates after every buy" : "· Awaiting first entry";
  held = Math.max(reportedHats, Number(ledgerState.summary.hats) || 0, sum(accounts, 1));
  funds = Number(ledgerState.summary.gp) || 0;
  progress = pct(held, goal, held > 0 && held < 6 ? 2 : 1);
  share = sharePct(held, supply);
  unassigned = supply - held - other;
  rowTotal = purchases.reduce((s, r) => s + r[2] * r[3], 0);
  costPerHat = Number(ledgerState.summary.costPerHat) || 0;
  let { key, account: filter } = currentSection();
  let proofId = proofIdFromPath() || (key === "acquisitions" && looksLikeProofId(filter) ? filter : "");
  if (proofId && (!ledgerReady || !knownProof(proofId))) {
    if (ledgerReady) {
      sectionKey = "acquisitions";
      sectionAccount = null;
      key = "acquisitions";
      filter = null;
    }
    proofId = "";
  }
  syncAddress();
  if (proofId) {
    $("#main").innerHTML = '<div class="heading"><div><h1>Purchase proof</h1><h2>Recorded Santa hat acquisition</h2></div><div class="quick"><a class="btn" href="/acquisitions">All acquisitions</a><a class="btn" href="https://prices.runescape.wiki/rs/item/1050" target="_blank" rel="noopener">Live Wiki prices</a></div></div>';
    $("#main").dataset.page = "proof";
    $("#main").insertAdjacentHTML("beforeend", proofView(proofId));
    document.title = "Purchase proof | SSTR";
    $("#site-menu").innerHTML =
      '<p class="menu-heading">Menu</p>' +
      Object.entries(pages)
        .map(([k, v]) => '<a class="btn" href="' + pageHref(k) + '">' + v[0] + "</a>")
        .join("");
    return;
  }
  const route = key === "item" ? "strategy" : Object.hasOwn(views, key) ? key : "strategy";
  const [label, title, subtitle] = route === "orders" && isFeePreview()
    ? ["Orders", "Fee conversion preview", "Sample orders and live Supabase status"]
    : pages[route];
  document.title = title.replace("&amp;", "&") + " | SSTR";
  $("#site-menu").innerHTML =
    '<p class="menu-heading">Menu</p>' +
    Object.entries(pages)
      .map(
        ([k, v]) =>
          '<a class="btn" href="' +
          pageHref(k) +
          '" ' +
          (route === k ? 'aria-current="page"' : "") +
          ">" +
          v[0] +
          "</a>",
      )
      .join("");
  const isHome = route === "strategy";
  const headerTools = isHome
    ? '<a class="btn" href="/about">About this strategy</a>'
    : '<a class="btn" href="/item">Item info</a>';
  $("#main").dataset.page = route;
  $("#main").innerHTML = `<div class="heading">
    <div class="heading-text"><h1>${title}</h1>${isHome ? "" : "<h2>" + subtitle + "</h2>"}</div>
    <div class="quick">${headerTools}<a class="btn" href="${wiki}" target="_blank" rel="noopener">Wiki ↗</a></div>
  </div>${views[route]()}`;
  if (route === "orders") refreshFees();
  if (keptVideo) $(".hero-video")?.replaceWith(keptVideo);
  if (route === "strategy") {
    const mode = refresh && previousMode ? Number(previousMode) : Number(key === "item");
    itemFacts(mode, refresh && exact);
  }
  if (route === "supply") walk(0);
  if (route === "accounts") filterAccounts();
  if (route === "acquisitions") setupBuys(filter);
  if ($(".graph")) setupChart();
  hideMemberTip();
  window.scrollTo(0, refresh ? previousScroll : 0);
  if (!refresh && key === "item") $(".inventory")?.scrollIntoView({ block: "start" });
}
document.addEventListener("click", async (event) => {
  const holder = event.target.closest(".ca-holder");
  if (!holder) return;
  const address = holder.dataset.ca;
  const status = holder.querySelector("em");
  if (!address) {
    holder.dataset.state = "pending";
    status.textContent = "Not live yet";
    clearTimeout(holder.copyTimer);
    holder.copyTimer = setTimeout(() => {
      holder.dataset.state = "";
      status.textContent = "Soon";
    }, 1400);
    return;
  }
  try {
    await navigator.clipboard.writeText(address);
    holder.dataset.state = "copied";
    status.textContent = "Copied";
  } catch {
    holder.dataset.state = "failed";
    status.textContent = "Copy failed";
  }
  clearTimeout(holder.copyTimer);
  holder.copyTimer = setTimeout(() => {
    holder.dataset.state = "";
    status.textContent = "Copy";
  }, 1400);
});
function setMenu(open) {
  document.body.classList.toggle("menu-open", open);
  const toggle = $(".menu-toggle");
  const backdrop = $(".menu-backdrop");
  const toolbar = $(".toolbar");
  if (toolbar) {
    document.documentElement.style.setProperty(
      "--menu-top",
      `${Math.round(toolbar.getBoundingClientRect().bottom)}px`,
    );
  }
  if (toggle) {
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
  if (backdrop) backdrop.hidden = !open;
}
function navigate() {
  setMenu(false);
  if (location.hash === "#main") {
    $("#main").focus();
    return;
  }
  render();
  $("#main").focus({ preventScroll: true });
}
document.addEventListener("click", (event) => {
  if (event.target.closest(".menu-toggle")) {
    setMenu(!document.body.classList.contains("menu-open"));
    return;
  }
  if (event.target.closest(".menu-backdrop")) {
    setMenu(false);
    return;
  }
  const a = event.target.closest("a[href]");
  if (
    !a ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    event.button ||
    a.target === "_blank" ||
    a.hasAttribute("download")
  )
    return;
  const url = new URL(a.href, location.href);
  if (url.hash === "#main") return;
  if (url.hash === "#hero-video") {
    event.preventDefault();
    $("#hero-video")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if (url.hash && url.pathname === location.pathname && !isAppUrl(url) && url.hash !== location.hash) return;
  if (url.hash && !isInPageHash(url.hash) && url.origin === location.origin) {
    const [key, person] = url.hash.slice(1).split("/");
    const mapped = normalizeRoute(key, person ?? null);
    if (mapped.key !== "strategy" || key === "strategy" || Object.hasOwn(pages, key) || key === "item" || routeAliases[key]) {
      event.preventDefault();
      sectionKey = mapped.key;
      sectionAccount = mapped.account;
      const next = canonicalHref(mapped.key, mapped.account);
      history.pushState(sectionState(mapped.key, mapped.account), "", next);
      navigate();
      return;
    }
  }
  if (!isAppUrl(url)) return;
  event.preventDefault();
  const nextPath = appHref(url);
  const parsed = new URL(nextPath, location.origin);
  const proofId = parsed.pathname.split("/").filter(Boolean);
  if (proofId[0] === "acquisitions" && proofId[1]) {
    sectionKey = "acquisitions";
    sectionAccount = decodeURIComponent(proofId[1]);
  } else {
    const part = parsed.pathname.split("/").filter(Boolean)[0] || "strategy";
    const account = part === "acquisitions" ? parsed.searchParams.get("account") : null;
    const mapped = normalizeRoute(part === "item" ? "item" : part, account);
    sectionKey = mapped.key;
    sectionAccount = mapped.account;
  }
  const next = canonicalHref(sectionKey, sectionAccount);
  history.pushState(sectionState(sectionKey, sectionAccount), "", next);
  navigate();
});
window.addEventListener("popstate", (event) => {
  if (event.state?.key) {
    const mapped = normalizeRoute(event.state.key, event.state.account ?? null);
    sectionKey = mapped.key;
    sectionAccount = mapped.account;
  } else {
    sectionKey = "";
    sectionAccount = null;
  }
  navigate();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setMenu(false);
});
window.addEventListener("resize", () => {
  if (window.innerWidth > 960) setMenu(false);
  else if (document.body.classList.contains("menu-open")) setMenu(true);
});
render();
function setupChart() {
  const graph = $(".graph");
  const plot = $("#plot");
  const tip = $(".tip");
  const summary = $("#market-summary");
  const legend = $(".market-legend");
  const sourceLabel = $(".market-source");
  const colors = { market: "#ffff51", cost: "#78ffff", guide: "#ffff51" };
  const names = { market: "Market price", cost: "Our avg cost", guide: "Guide price" };
  const marketLink = out("https://prices.runescape.wiki/rs/item/1050", "RuneScape Wiki ↗");
  const fullGP = (value) => num(Math.round(value)) + " gp";
  const date = (time, showTime = false) =>
    new Date(time * 1000).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
      ...(showTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    });
  const purchasesByTime = ledgerState.entries
    .filter((entry) => entry.kind === "hat_acquisition" && Number(entry.hat_quantity) > 0)
    .map((entry) => ({
      t: Date.parse(entry.occurred_at) / 1000,
      qty: Number(entry.hat_quantity),
      paid: Number(entry.rs3_gp),
    }))
    .filter((entry) => Number.isFinite(entry.t) && entry.paid > 0)
    .sort((a, b) => a.t - b.t);
  let totalSpent = 0,
    totalHats = 0;
  const costs = purchasesByTime.map(({ t, qty, paid }) => {
    totalSpent += paid;
    totalHats += qty;
    return { t, cost: totalSpent / totalHats, paid: paid / qty, qty };
  });

  let controller,
    points = [],
    current = -1,
    chart;
  const maxAge = 5 * 60 * 1000;
  function hide() {
    tip.hidden = true;
    current = -1;
    plot.querySelector("#marker")?.setAttribute("visibility", "hidden");
  }
  function display(data, stale = false) {
    const { start, step, latest } = data;
    const rows = data.rows.map(([t, buy, sell]) => ({ t, buy: buy ?? undefined, sell: sell ?? undefined }));
    const end = Math.max(data.end, ...["highTime", "lowTime"].map((key) => latest?.[key] || 0));
    const visibleCosts = costs.filter((p) => p.t >= start && p.t <= end);
    const prior = costs.findLast((p) => p.t < start);
    const costLine = prior ? [{ t: start, cost: prior.cost }, ...visibleCosts] : [...visibleCosts];
    if (costLine.length) costLine.push({ t: end, cost: costLine.at(-1).cost });
    // Use the midpoint when both sides traded. Sparse intervals can report just one side.
    const trades = new Map(rows.map((row) => [row.t, row]));
    for (const [field, key] of [["high", "buy"], ["low", "sell"]]) {
      const t = latest?.[field + "Time"];
      if (latest?.[field] > 0 && t >= start && !rows.some((r) => r[key] && r.t <= t && t < r.t + step && r.t < rows.at(-1).t)) {
        trades.set(t, { ...trades.get(t), t, [key]: latest[field], trade: true });
      }
    }
    // Do not draw a duplicate point for a bucket containing a single identical trade.
    const lastBucket = rows.at(-1);
    if (lastBucket && [...trades.values()].some((p) => p.trade && p.t > lastBucket.t && p.t < lastBucket.t + step &&
        p.buy === lastBucket.buy && p.sell === lastBucket.sell)) trades.delete(lastBucket.t);
    const list = [...trades.values()].sort((a, b) => a.t - b.t).map((p) => ({
      ...p, market: p.buy && p.sell ? (p.buy + p.sell) / 2 : p.buy || p.sell,
    }));
    const incomplete = list.length && list[0].t - start > (end - start) * 0.15;
    const series = [];
    if (list.length) {
      series.push({ key: "market", list });
      const last = list.at(-1);
      const delta = (last.market / list[0].market - 1) * 100;
      const movement = list.length > 1
        ? `<span id="delta" class="${Number(delta.toFixed(2)) < 0 ? "down" : ""}">${signedPct(delta)} ${incomplete ? "since " + date(list[0].t) : "over " + activeRange.toUpperCase()}</span>`
        : "";
      const type = last.buy && last.sell ? "Midpoint" : last.buy ? "Instant buy" : "Instant sell";
      summary.innerHTML = `<strong>${fullGP(last.market)}</strong> ${movement}
        <span class="market-stamp">${type} · ${date(last.t, true)} UTC</span>
        <a class="verify-price" href="${exchangeWiki}" target="_blank" rel="noopener">Verify price ↗</a>`;
      publishLivePrice(last.market);
    } else {
      summary.textContent = "No market trades reported for this period.";
    }
    const interval = step >= 86400 ? "Daily" : step >= 3600 ? step / 3600 + "h" : step / 60 + "m";
    sourceLabel.innerHTML =
      (stale ? "Cached · " : "") +
      (incomplete ? "From " + date(list[0].t) + " · " : "") +
      interval +
      " averages · UTC · " +
      marketLink;
    if (costLine.length) series.push({ key: "cost", list: costLine });
    chart = { start, end, series, visibleCosts };
    legend.innerHTML =
      series
        .map(({ key }) => `<span style="--key:${colors[key]}" class="${key}">${names[key]}</span>`)
        .join("") + (visibleCosts.length ? '<span class="purchase-key">Our buys</span>' : "");
    draw();
  }
  function draw() {
    if (!chart || !graph.clientWidth) return;
    hide();
    const { start, end, series, visibleCosts } = chart;
    const width = graph.clientWidth,
      height = graph.clientHeight;
    const left = 54,
      right = width - 9,
      top = 14,
      bottom = height - 32;
    const values = series
      .flatMap(({ key, list }) => list.map((p) => p[key]))
      .concat(visibleCosts.map((p) => p.paid));
    points = [];
    if (!values.length) {
      plot.innerHTML = '<text x="50%" y="50%" text-anchor="middle">No observations in this range</text>';
      return;
    }
    const min = Math.min(...values),
      max = Math.max(...values);
    const tick = Math.max(1e7, Math.ceil((max - min) / 3.5e7) * 1e7);
    const low = Math.max(0, (min + max) / 2 - 2 * tick);
    const X = (time) => left + ((time - start) / (end - start)) * (right - left);
    const Y = (value) => bottom - ((value - low) / (4 * tick)) * (bottom - top);
    let svg = `<defs><linearGradient id="market-fill" x1="0" x2="0" y1="0" y2="1">
      <stop stop-color="#f9ad46" stop-opacity=".17"/><stop offset="1" stop-color="#f9ad46" stop-opacity=".045"/>
      </linearGradient></defs>`;
    for (let i = 0; i <= 4; i++) {
      const value = low + i * tick,
        y = Y(value);
      svg += `<text x="${left - 9}" y="${y + 4}" text-anchor="end">${gp(value)}</text>
        <path stroke="#292417" stroke-dasharray="4 5" d="M${left} ${y}H${right}"/>`;
    }
    svg += `<path d="M${left} ${top}V${bottom}H${right}" fill="none" stroke="#9a8d78"/>`;
    const count = Math.max(3, Math.min(activeRange === "7d" ? 8 : 15, Math.floor((right - left) / 76)));
    const short = ["6h", "24h"].includes(activeRange);
    for (let i = 0; i < count; i++) {
      const time = start + ((end - start) * i) / (count - 1);
      const label = new Date(time * 1000).toLocaleString("en-GB", {
        timeZone: "UTC",
        ...(short ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }),
      });
      const anchor = i === 0 ? "start" : i === count - 1 ? "end" : "middle";
      if (i > 0) svg += `<path stroke="#292417" stroke-dasharray="4 5" d="M${X(time)} ${top} V${bottom}"/>`;
      svg += `<text text-anchor="${anchor}" x="${X(time)}" y="${height - 8}">${label}</text>`;
    }
    const byTime = new Map();
    for (const { key, list } of series) {
      const stepped = key === "cost";
      let path = "";
      for (const point of list) {
        const x = X(point.t),
          y = Y(point[key]);
        path += !path ? `M${x} ${y}` : stepped ? `H${x}V${y}` : `L${x} ${y}`;
        if (!stepped || point.qty) {
          byTime.set(point.t, { ...byTime.get(point.t), ...point, x });
        }
      }
      if (!stepped && list.length > 1) {
        svg += `<path fill="url(#market-fill)" d="${path} V${bottom} H${X(list[0].t)} Z"/>`;
      }
      svg += `<path fill="none" stroke="${colors[key]}" stroke-width="${stepped ? 2 : 2.4}"
        stroke-linejoin="round" stroke-linecap="round" ${stepped ? 'stroke-dasharray="7 6"' : ""} d="${path}"/>`;
      const last = list.at(-1);
      svg += `<circle cx="${X(last.t)}" cy="${Y(last[key])}" fill="${colors[key]}" r="4"/>`;
    }
    for (const p of visibleCosts) {
      svg += `<circle cx="${X(p.t)}" cy="${Y(p.paid)}" r="4" fill="#76ff51" stroke="#130e09" stroke-width="1.5"/>`;
    }
    points = [...byTime.values()]
      .sort((a, b) => a.t - b.t)
      .map((p) => ({
        ...p,
        cost: costs.findLast((c) => c.t <= p.t)?.cost,
        y: Y,
      }));
    plot.innerHTML = svg + '<g id="marker" visibility="hidden"></g>';
  }
  function inspect(index) {
    if (!points.length) return;
    current = Math.max(0, Math.min(index, points.length - 1));
    const p = points[current],
      marker = plot.querySelector("#marker");
    const fields = Object.keys(colors).filter((k) => p[k] > 0);
    const dots = fields
      .map((k) => `<circle cy="${p.y(p[k])}" fill="${colors[k]}" stroke="#fff" stroke-width="2" r="4.5"/>`)
      .join("");
    marker.setAttribute("visibility", "visible");
    marker.setAttribute("transform", `translate(${p.x} 0)`);
    marker.innerHTML =
      `<path stroke="#fff9" stroke-dasharray="4 4" d="M0 14V${graph.clientHeight - 32}"/>` + dots;
    tip.innerHTML =
      `<strong>${date(p.t, true)} UTC</strong>` +
      fields
        .map((k) => `<div><span style="color:${colors[k]}">${names[k]}</span><b>${fullGP(p[k])}</b></div>`)
        .join("") +
      ["buy", "sell"].filter((key) => p[key]).map((key) =>
        `<div><span>Instant ${key}</span><b>${fullGP(p[key])}</b></div>`
      ).join("") +
      (p.qty ? `<div><span>Purchased ×${p.qty}</span><b>${fullGP(p.paid)} ea.</b></div>` : "");
    tip.hidden = false;
    const maxLeft = graph.clientWidth - tip.offsetWidth;
    tip.style.left =
      Math.max(0, Math.min(maxLeft, p.x + 14 <= maxLeft ? p.x + 14 : p.x - tip.offsetWidth - 14)) + "px";
    tip.style.top =
      Math.max(
        0,
        Math.min(graph.clientHeight - tip.offsetHeight - 10, p.y(p[fields[0]]) - tip.offsetHeight / 2),
      ) + "px";
  }
  function follow(event) {
    if (!points.length) return;
    const x = event.clientX - graph.getBoundingClientRect().left;
    inspect(points.reduce((a, p, i) => (Math.abs(x - p.x) < Math.abs(x - points[a].x) ? i : a), 0));
  }
  graph.onpointerdown = graph.onpointermove = follow;
  graph.onpointerleave = (e) => {
    if (e.pointerType !== "touch") hide();
  };
  graph.onblur = graph.onpointercancel = hide;
  graph.onkeydown = (e) => {
    if (e.key === "Escape") hide();
    const moves = {
      Home: 0,
      End: points.length - 1,
      ArrowLeft: current < 0 ? points.length - 1 : current - 1,
      ArrowRight: current + 1,
    };
    if (Object.hasOwn(moves, e.key)) {
      e.preventDefault();
      inspect(moves[e.key]);
    }
  };
  async function load(range) {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    const cached = marketCache.get(range);
    activeRange = range;
    $$("[data-range]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.range === range));
    if (cached) {
      display(cached.data, Date.now() - cached.time >= maxAge);
      if (Date.now() - cached.time < maxAge) return;
    } else {
      hide();
      points = [];
      chart = null;
      summary.textContent = "Loading Santa hat trades…";
      plot.innerHTML = legend.innerHTML = sourceLabel.innerHTML = "";
    }
    try {
      const response = await fetch("/api/market?range=" + range, { signal: request.signal });
      if (!response.ok) throw Error("Market unavailable");
      const data = await response.json();
      if (request.signal.aborted) return;
      display(data);
      marketCache.set(range, { data, time: Date.now() });
    } catch {
      if (request.signal.aborted || cached) return;
      if (range === "6h" || range === "24h") {
        summary.textContent = "Intraday history unavailable. Try again or select a longer period for daily prices.";
        return;
      }
      summary.textContent = "Trade history unavailable. Showing daily guide prices.";
      const last = Date.parse(guide.at(-1)[0]) / 1000;
      const days = { "7d": 7, "30d": 30, "6m": 180, "1y": 365 }[range];
      const list = guide
        .map(([d, guide]) => ({ t: Date.parse(d) / 1000, guide }))
        .filter((p) => p.t >= last - days * 86400);
      chart = { start: list[0].t - 1, end: last, series: [{ key: "guide", list }], visibleCosts: [] };
      sourceLabel.innerHTML = "Through " + date(last) + " · " + out(exchangeWiki, "Grand Exchange ↗");
      legend.textContent = "Daily guide · " + date(list[0].t) + " – " + date(last);
      publishLivePrice(list.at(-1).guide);
      draw();
    }
  }
  $$("[data-range]").forEach((b) => (b.onclick = () => load(b.dataset.range)));
  const observer = new ResizeObserver(draw);
  observer.observe(graph);
  const refresh = () => {
    if (!document.hidden) load(activeRange);
  };
  const timer = setInterval(refresh, maxAge);
  document.addEventListener("visibilitychange", refresh);
  stopChart = () => {
    controller?.abort();
    observer.disconnect();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
  load(activeRange);
}
