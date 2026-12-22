import { timingSafeEqual, createHash } from "node:crypto";

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function fail(message, status = 400) {
  return json({ error: message }, status);
}

export async function readJson(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new Error("Send a valid JSON object.");
  }
}

export function requireAdmin(request) {
  const secret = process.env.ADMIN_TOKEN;
  if (!secret || secret.length < 32) throw new Error("ADMIN_TOKEN is not configured securely.");
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const expected = createHash("sha256").update(secret).digest();
  const actual = createHash("sha256").update(token).digest();
  if (!token || !timingSafeEqual(expected, actual)) {
    return fail("Administrator authentication required.", 401);
  }
}

export function text(value, name, max = 200) {
  if (typeof value !== "string") throw new Error(`${name} is required.`);
  const result = value.trim();
  if (!result || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) {
    throw new Error(`${name} must be between 1 and ${max} characters.`);
  }
  return result;
}

export function integer(value, name, max = Number.MAX_SAFE_INTEGER) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(number) || number <= 0 || number > max) {
    throw new Error(`${name} must be a positive whole number.`);
  }
  return number;
}

export function decimal(value, name) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1e12) {
    throw new Error(`${name} must be a valid non-negative amount.`);
  }
  return number.toFixed(8);
}

export function id(value) {
  return integer(value, "Record ID", 1e12);
}

export async function handleRequest(request, handler) {
  try {
    return await handler(request);
  } catch (error) {
    console.error("SSTR request failed:", error instanceof Error ? error.message : "Unknown error");
    const message = error instanceof Error ? error.message : "Request failed.";
    const status = /unique|duplicate/i.test(message) ? 409 : 400;
    return fail(message, status);
  }
}
