import { handleRequest, json } from "../lib/http.mjs";

const source = "https://secure.runescape.com/m=itemdb_rs/api/graph/1050.json";

export async function GET(request) {
  return handleRequest(request, async () => {
    const response = await fetch(source, { headers: { "user-agent": "SSTR collection price tracker" } });
    if (!response.ok) throw new Error("The official RuneScape guide price is temporarily unavailable.");
    const data = await response.json();
    const guide = Object.entries(data.daily || {})
      .map(([timestamp, value]) => [new Date(Number(timestamp)).toISOString().slice(0, 10), value])
      .filter(([, value]) => Number.isSafeInteger(value) && value > 0)
      .sort(([a], [b]) => a.localeCompare(b));
    if (!guide.length) throw new Error("No official item 1050 guide prices were returned.");
    return json({ source, guide });
  });
}
