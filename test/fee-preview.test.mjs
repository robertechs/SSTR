import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../api/fee-orders.js";

test("preview diagnostics distinguish setup, empty feed, permission and network failures", async t => {
  const url = "NEXT_PUBLIC_SUPABASE_URL", key = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY";
  const saved = [url,key].map(name => [name, process.env[name]]);
  t.after(() => {
    for (const [name, value] of saved)
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
  });
  delete process.env[url];
  delete process.env[key];
  const request = new Request("https://example.test/api/fee-orders?check=1");
  const check = async () => {
    const response = await GET(request);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };
  assert.deepEqual(await check(), { enabled: false, orders: [] });
  process.env[url] = "https://example.test";
  assert.equal((await check()).reason, "settings");
  process.env[key] = "sb_publishable_test";
  let status = 200;
  t.mock.method(globalThis, "fetch", async (endpoint, options) => {
    assert.equal(endpoint.pathname, "/rest/v1/sstr_fee_feed");
    assert.equal(options.method ?? "GET", "GET");
    return Response.json(status === 200 ? [] : { error: "secret details" }, { status });
  });
  assert.deepEqual(await check(), { enabled: true, orders: [] });
  for (const [code, reason] of [[401,"access"], [403,"access"], [404,"table"], [500,"network"]]) {
    status = code;
    const result = await check();
    assert.equal(result.reason, reason);
    assert.doesNotMatch(JSON.stringify(result), /secret details/);
  }
  assert.equal((await (await GET()).json()).reason, undefined);
});
