import { getDb, initializeDatabase } from "../../lib/db.mjs";
import { fail, handleRequest, id, json, readJson, requireAdmin } from "../../lib/http.mjs";

export async function PATCH(request) {
  return handleRequest(request, async () => {
    const unauthorized = requireAdmin(request);
    if (unauthorized) return unauthorized;
    await initializeDatabase();
    const body = await readJson(request);
    const orderId = id(body.id);
    const status = body.status === "delivered" ? "delivered" : body.status === "cancelled" ? "cancelled" : null;
    if (!status) return fail("Status must be delivered or cancelled.");
    const rows = await getDb()`
      UPDATE supplier_orders
      SET status = ${status}, delivered_at = CASE WHEN ${status} = 'delivered' THEN now() ELSE NULL END
      WHERE id = ${orderId} AND status = 'ordered'
      RETURNING *
    `;
    if (!rows.length) return fail("Only a pending supplier order can be updated.", 409);
    return json({ order: rows[0] });
  });
}
