import assert from "node:assert/strict";
import test from "node:test";
import { handleMeta } from "../src/meta.js";

const META = { name: "w", description: "d", version: "1.0.0", endpoints: [], source: "s" };

test("handleMeta response is unchanged from v1", async () => {
  const res = handleMeta(new URL("https://h.example/prefix/_meta"), META);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=60");
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await res.json(), { status: "live", ...META });
});

test("handleMeta: non-meta paths return null, options still work", () => {
  assert.equal(handleMeta(new URL("https://h.example/other"), META), null);
  const res = handleMeta(new URL("https://h.example/_meta"), META, {
    cacheSeconds: 5,
    cors: false,
  });
  assert.equal(res.headers.get("cache-control"), "public, max-age=5");
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("meta may override status", async () => {
  const res = handleMeta(new URL("https://h.example/_meta"), { ...META, status: "degraded" });
  assert.equal((await res.json()).status, "degraded");
});
