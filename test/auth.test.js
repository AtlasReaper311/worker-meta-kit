import assert from "node:assert/strict";
import test from "node:test";
import {
  authenticate,
  readBearer,
  requireAuth,
  safeEqual,
  unauthorized,
} from "../src/auth.js";

const req = (headers = {}) => new Request("https://w.example/x", { headers });
const bearer = (t) => req({ authorization: `Bearer ${t}` });

test("safeEqual: equal, different, different length, empty, non-string", async () => {
  assert.equal(await safeEqual("s3cret", "s3cret"), true);
  assert.equal(await safeEqual("s3cret", "s3creT"), false);
  assert.equal(await safeEqual("s3cret", "s3cret-longer"), false);
  assert.equal(await safeEqual("", ""), true);
  assert.equal(await safeEqual("a", ""), false);
  assert.equal(await safeEqual("héllo", "héllo"), true);
  assert.equal(await safeEqual(undefined, "x"), false);
  assert.equal(await safeEqual("x", null), false);
  assert.equal(await safeEqual(1, 1), false);
});

test("readBearer: needs the scheme, case-insensitive, no stray parts", () => {
  assert.equal(readBearer(bearer("abc")), "abc");
  assert.equal(readBearer(req({ authorization: "bearer abc" })), "abc");
  assert.equal(readBearer(req({ authorization: "abc" })), null);
  assert.equal(readBearer(req({ authorization: "Basic abc" })), null);
  assert.equal(readBearer(req({ authorization: "Bearer " })), null);
  assert.equal(readBearer(req({ authorization: "Bearer a b" })), null);
  assert.equal(readBearer(req()), null);
});

test("authenticate: reasons", async () => {
  assert.deepEqual(await authenticate(bearer("t"), "t"), { ok: true });
  assert.deepEqual(await authenticate(bearer("x"), "t"), {
    ok: false,
    reason: "mismatch",
  });
  assert.deepEqual(await authenticate(req(), "t"), {
    ok: false,
    reason: "missing",
  });
  for (const unset of [undefined, null, ""]) {
    assert.deepEqual(await authenticate(bearer("anything"), unset), {
      ok: false,
      reason: "not_configured",
    });
    // The classic hole: an empty secret plus an empty-ish credential.
    assert.deepEqual(await authenticate(req(), unset), {
      ok: false,
      reason: "not_configured",
    });
  }
});

test("requireAuth: work runs only after auth passes", async () => {
  let ran = 0;
  const work = () => {
    ran += 1;
    return Response.json({ ok: true });
  };

  for (const r of [req(), bearer("wrong")]) {
    const res = await requireAuth(r, "t", work);
    assert.equal(res.status, 401);
  }
  assert.equal(await requireAuth(bearer("t"), undefined, work).then((x) => x.status), 401);
  assert.equal(ran, 0, "work must not run on any rejected request");

  const ok = await requireAuth(bearer("t"), "t", work);
  assert.equal(ok.status, 200);
  assert.equal(ran, 1);
});

test("requireAuth: body is never read before auth", async () => {
  let pulled = false;
  const body = new ReadableStream({
    pull(controller) {
      pulled = true;
      controller.enqueue(new TextEncoder().encode("{}"));
      controller.close();
    },
  }, { highWaterMark: 0 });
  const request = new Request("https://w.example/x", {
    method: "POST",
    body,
    duplex: "half",
    headers: { authorization: "Bearer wrong" },
  });
  const res = await requireAuth(request, "t", async () => {
    await request.text();
    return Response.json({ ok: true });
  });
  assert.equal(res.status, 401);
  assert.equal(pulled, false);
});

test("401 body and headers are identical for every failure reason", async () => {
  const bodies = [];
  for (const [r, secret] of [
    [req(), "t"],
    [bearer("x"), "t"],
    [bearer("x"), undefined],
  ]) {
    const res = await requireAuth(r, secret, () => new Response("no"));
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.match(res.headers.get("www-authenticate"), /^Bearer/);
    bodies.push(await res.text());
  }
  assert.equal(new Set(bodies).size, 1);
  assert.equal(JSON.parse(bodies[0]).error, "unauthorized");
});

test("onReject receives the reason; a throwing hook does not change the answer", async () => {
  const seen = [];
  await requireAuth(bearer("x"), "t", () => new Response("no"), {
    onReject: (reason) => seen.push(reason),
  });
  assert.deepEqual(seen, ["mismatch"]);
  const res = await requireAuth(req(), "t", () => new Response("no"), {
    onReject: () => {
      throw new Error("hook broke");
    },
  });
  assert.equal(res.status, 401);
});

test("unauthorized: extra headers are merged", () => {
  const res = unauthorized({ vary: "Origin" });
  assert.equal(res.headers.get("vary"), "Origin");
  assert.equal(res.status, 401);
});
