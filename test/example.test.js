import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker from "../src/index.js";

const ctx = { waitUntil() {} };
const call = (path, init, env = {}) =>
  worker.fetch(new Request(`https://w.example${path}`, init), env, ctx);

test("v1 routes answer as before", async () => {
  assert.deepEqual(await (await call("/")).json(), {
    hello: "from worker-meta-kit",
    try: ["/_meta", "/health", "/boom"],
  });
  assert.deepEqual(await (await call("/health")).json(), {
    ok: true,
    name: "worker-meta-kit-example",
    version: "2.0.0",
  });
  const boom = await call("/boom");
  assert.equal(boom.status, 500);
  assert.equal((await call("/nope")).status, 404);
});

test("/_meta lists the admin route and has the six base fields", async () => {
  const meta = await (await call("/_meta")).json();
  for (const k of ["name", "description", "version", "endpoints", "status", "source"]) {
    assert.ok(k in meta, k);
  }
  assert.ok(meta.endpoints.some((e) => e.path === "/admin/reset" && e.method === "POST"));
});

test("POST /admin/reset: authenticates before changing anything", async () => {
  const env = { ADMIN_TOKEN: "tok" };
  const good = { method: "POST", headers: { authorization: "Bearer tok" } };
  await call("/admin/reset", good, env); // start from zero
  await call("/");
  await call("/");

  for (const headers of [{}, { authorization: "Bearer wrong" }]) {
    const res = await call("/admin/reset", { method: "POST", headers }, env);
    assert.equal(res.status, 401);
  }
  const unset = await call("/admin/reset", { method: "POST", headers: { authorization: "Bearer tok" } }, {});
  assert.equal(unset.status, 401);

  const ok = await call(
    "/admin/reset",
    { method: "POST", headers: { authorization: "Bearer tok" } },
    env,
  );
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).cleared, 2, "rejected calls must not have cleared the counter");

  const again = await call(
    "/admin/reset",
    { method: "POST", headers: { authorization: "Bearer tok" } },
    env,
  );
  assert.equal((await again.json()).cleared, 0);
});

test("admin CORS: allowlisted origin reflected, preflight answered", async () => {
  const env = { ADMIN_TOKEN: "tok", ALLOWED_ORIGINS: "https://a.example" };
  const pre = await call(
    "/admin/reset",
    { method: "OPTIONS", headers: { origin: "https://a.example" } },
    env,
  );
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://a.example");
  assert.equal(pre.headers.get("access-control-allow-methods"), "POST, OPTIONS");

  const denied = await call(
    "/admin/reset",
    { method: "POST", headers: { origin: "https://a.example" } },
    env,
  );
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("access-control-allow-origin"), "https://a.example");
});

test("every version declaration agrees with VERSION", () => {
  const version = readFileSync(new URL("../VERSION", import.meta.url), "utf8").trim();
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.version, version);
  assert.match(readFileSync(new URL("../README.md", import.meta.url), "utf8"), new RegExp(`version-${version}-`));
  for (const f of ["auth", "cors", "envelope", "meta"]) {
    const src = readFileSync(new URL(`../src/${f}.js`, import.meta.url), "utf8");
    assert.match(src.split("\n")[1], new RegExp(`worker-meta-kit v${version.replaceAll(".", "\\.")} ::`), f);
  }
});
