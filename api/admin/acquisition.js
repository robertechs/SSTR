import { getDb, getLedger, initializeDatabase } from "../../lib/db.mjs";
import { handleRequest, integer, json, readJson, requireAdmin, text } from "../../lib/http.mjs";

export async function POST(request) {
  return handleRequest(request, async () => {
    const unauthorized = requireAdmin(request);
    if (unauthorized) return unauthorized;
    await initializeDatabase();
    const body = await readJson(request);
    const kind = body.kind === "gp_allocation" ? "gp_allocation" : body.kind === "hat_acquisition" ? "hat_acquisition" : null;
    if (!kind) throw new Error("Select a GP allocation or Santa hat acquisition.");
    const rs3Gp = integer(body.rs3Gp, kind === "gp_allocation" ? "Allocated RS3 GP" : "Total RS3 GP paid");
    const hatQuantity = kind === "hat_acquisition" ? integer(body.hatQuantity, "Santa hat quantity", 100000) : 0;
    const notes = body.notes ? text(body.notes, "Notes", 1000) : null;
    const { summary } = await getLedger();
    if (rs3Gp > summary.gp) throw new Error("Recorded GP balance is insufficient for this entry.");
    const rows = await getDb()`
      INSERT INTO ledger_entries (kind, rs3_gp, hat_quantity, notes)
      VALUES (${kind}, ${rs3Gp}, ${hatQuantity}, ${notes}) RETURNING *
    `;
    return json({ entry: rows[0] }, 201);
  });
}
