const endpoint = "https://prices.runescape.wiki/api/v2/rs/";
const ranges = new Set(["6h", "24h", "7d", "30d", "6m", "1y"]);

async function getPrices(route) {
  const response = await fetch(endpoint + route, {
    headers: { "User-Agent": "SSTR Santa hat history - https://sstr-collection.vercel.app" },
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw Error("Price service unavailable");
  return response.json();
}

export async function GET(request) {
  const range = new URL(request.url).searchParams.get("range") || "7d";
  if (!ranges.has(range)) return Response.json({ error: "Unsupported range" }, { status: 400 });
  try {
    const [history, quotes] = await Promise.all([
      getPrices("timeseries?id=1050&lookback=" + range),
      getPrices("latest?id=1050").catch(() => null),
    ]);
    const { startTimestamp, endTimestamp, timestep, data } = history;
    if (!Array.isArray(data) || !(endTimestamp > startTimestamp) || !(timestep > 0)) {
      throw Error("Incomplete history");
    }
    const rows = data
      .filter((row) => Number.isFinite(row.timestamp) && (row.avgHighPrice > 0 || row.avgLowPrice > 0))
      .map((row) => [row.timestamp, row.avgHighPrice, row.avgLowPrice])
      .sort((a, b) => a[0] - b[0]);
    return Response.json(
      {
        start: startTimestamp,
        end: endTimestamp,
        step: timestep,
        rows,
        latest: quotes?.data?.["1050"] || null,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=30",
          "Vercel-CDN-Cache-Control": "s-maxage=120, stale-while-revalidate=180",
        },
      },
    );
  } catch {
    return Response.json({ error: "Market history unavailable" }, { status: 503 });
  }
}
