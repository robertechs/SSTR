// Server only. The web application never needs a privileged Supabase key.
export function orderStore(url, secret, creator) {
  const endpoint = new URL("/rest/v1/sstr_fee_orders", url);
  if (endpoint.protocol !== "https:" || !secret?.startsWith("sb_secret_"))
    throw Error("Set the Supabase URL and SUPABASE_SECRET_KEY on the worker");
  async function request(query, method = "GET", data) {
    const response = await fetch(endpoint + "?" + new URLSearchParams(query), {
      method, redirect: "error", signal: AbortSignal.timeout(6000), cache: "no-store",
      headers: { apikey: secret, "Content-Type": "application/json", Prefer: "return=representation" },
      body: data && JSON.stringify(data),
    });
    if (!response.ok) throw Error("Supabase HTTP " + response.status);
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length > 1 || (method !== "GET" && !rows.length))
      throw Error("Order changed concurrently");
    return rows[0];
  }
  return {
    active: () => request({ creator: "eq." + creator, stage: "not.in.(funded,claim_failed)", limit: "2" }),
    insert: data => request({}, "POST", { ...data, creator }),
    update: (row, data) => request({ creator: "eq." + creator, id: "eq." + row.id, stage: "eq." + row.stage }, "PATCH", data),
  };
}
