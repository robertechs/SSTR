import { getLedger } from "../lib/db.mjs";
import { handleRequest, json } from "../lib/http.mjs";
import { personalLedgerBase } from "../lib/personal.mjs";

async function withLocalLedger(base) {
  try {
    const { mergeLocalLedger } = await import("../lib/wallet-orders.mjs");
    return mergeLocalLedger(base);
  } catch {
    return base;
  }
}

export async function GET(request) {
  return handleRequest(request, async () => {
    let base;
    try {
      base = process.env.DATABASE_URL ? await getLedger() : personalLedgerBase();
    } catch {
      base = personalLedgerBase();
    }
    return json(await withLocalLedger(base));
  });
}
