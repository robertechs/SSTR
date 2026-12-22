import { fail, handleRequest, json, requireAdmin } from "../../lib/http.mjs";

export async function POST(request) {
  return handleRequest(request, async () => {
    const unauthorized = requireAdmin(request);
    return unauthorized || json({ authenticated: true });
  });
}
