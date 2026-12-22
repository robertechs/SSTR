import { json } from "../lib/http.mjs";

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url && !key) return json({ enabled: false, orders: [] });
  try {
    const endpoint = new URL("/rest/v1/sstr_fee_feed", url);
    if (!key || endpoint.protocol !== "https:") throw Error();
    endpoint.search = "select=id,stage,claimed_lamports,transfer_signature&order=id.desc&limit=25";
    const result = await fetch(endpoint, {
      headers: { apikey: key }, signal: AbortSignal.timeout(4000), redirect: "error", cache: "no-store",
    });
    if (!result.ok) throw Error();
    const rows = await result.json();
    const orders = rows.map(({ id, stage, claimed_lamports, transfer_signature }) => {
      if (!Number.isSafeInteger(id) || id < 1 || !/^[a-z_]+$/.test(stage)) throw Error();
      return {
        id: "fee-" + id, reference: "SSTR-" + String(id).padStart(4, "0"),
        stage: "fee_" + stage,
        amount: Number.isSafeInteger(claimed_lamports) ? claimed_lamports : null,
        transactionSignature: stage === "funded" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(transfer_signature)
          ? transfer_signature : null,
      };
    });
    return Response.json({ enabled: true, orders }, { headers: {
      "Cache-Control": "public, max-age=0, s-maxage=2, stale-while-revalidate=2",
    } });
  } catch {
    return json({ error: "Fee history temporarily unavailable." }, 503);
  }
}
