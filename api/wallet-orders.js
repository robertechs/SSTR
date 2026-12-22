import { confirmHatPurchase, getLocalOrders } from "../lib/wallet-orders.mjs";
import { handleRequest, json, readJson, text } from "../lib/http.mjs";

export async function GET() {
  return json(getLocalOrders());
}

export async function POST(request) {
  return handleRequest(request, async () => {
    const body = await readJson(request);
    if (body.action !== "hat_purchased") throw new Error("Unsupported wallet order action.");
    return json(confirmHatPurchase(text(body.reference, "Order reference")));
  });
}
