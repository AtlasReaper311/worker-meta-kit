import assert from "node:assert/strict";
import test from "node:test";
import { LEVELS, buildEnvelope, notify, notifyFailure } from "../src/envelope.js";

function quiet(fn) {
  const log = console.log;
  const lines = [];
  console.log = (line) => lines.push(line);
  return fn(lines).finally(() => {
    console.log = log;
  });
}

test("level vocabulary is closed at four", () => {
  assert.deepEqual(LEVELS, ["success", "info", "warning", "failure"]);
});

test("buildEnvelope: v1 shape, undefined keys dropped, bad level coerced", () => {
  assert.deepEqual(
    buildEnvelope({ SERVICE_NAME: "svc" }, { level: "failure", title: "t" }),
    { source: "svc", level: "failure", title: "t" },
  );
  assert.deepEqual(
    buildEnvelope({}, { level: "panic", title: "t", message: "m", fields: { a: 1 }, source: "x" }),
    { source: "x", level: "info", title: "t", message: "m", fields: { a: 1 } },
  );
  assert.equal(buildEnvelope({}, { title: "t" }).source, "worker");
});

test("notify via service binding: path, auth header, body unchanged from v1", async () => {
  const calls = [];
  const env = {
    SERVICE_NAME: "svc",
    NOTIFY_TOKEN: "tok",
    NOTIFY: { fetch: async (url, init) => (calls.push([url, init]), new Response("ok")) },
  };
  const out = await notify(env, { level: "warning", title: "t" });
  assert.deepEqual(out, { delivered: true, via: "binding" });
  const [url, init] = calls[0];
  assert.equal(url, "https://sink/notify");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.authorization, "Bearer tok");
  assert.equal(init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(init.body), { source: "svc", level: "warning", title: "t" });
});

test("notify: custom path, console tier and never throws", async () => {
  await quiet(async (lines) => {
    const none = await notify({}, { level: "info", title: "t" });
    assert.deepEqual(none, { delivered: false, via: "console" });
    assert.equal(JSON.parse(lines[0]).delivered, false);

    const boom = await notify(
      { NOTIFY: { fetch: async () => { throw new Error("down"); } } },
      { level: "failure", title: "t" },
      { path: "/x" },
    );
    assert.deepEqual(boom, { delivered: false, via: "console" });
    assert.equal(JSON.parse(lines[1]).error, "down");
  });
});

test("notifyFailure: failure envelope, waitUntil when ctx given", async () => {
  const calls = [];
  const env = {
    SERVICE_NAME: "svc",
    NOTIFY: { fetch: async (u, init) => (calls.push(JSON.parse(init.body)), new Response("ok")) },
  };
  const pending = [];
  const p = notifyFailure(env, { waitUntil: (x) => pending.push(x) }, new Error("bad"), {
    title: "it broke",
    fields: { path: "/x" },
  });
  assert.equal(pending.length, 1);
  await p;
  assert.deepEqual(calls[0], {
    source: "svc",
    level: "failure",
    title: "it broke",
    message: "bad",
    fields: { path: "/x" },
  });

  await notifyFailure(env, null, "plain string");
  assert.equal(calls[1].title, "unhandled error");
  assert.equal(calls[1].message, "plain string");
});
