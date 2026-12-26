import assert from "node:assert/strict";
import test from "node:test";
import { corsHeaders, parseOrigins, preflight } from "../src/cors.js";

const from = (origin, method = "GET") =>
  new Request("https://w.example/x", {
    method,
    headers: origin ? { origin } : {},
  });

const ALLOWED = ["https://a.example", "https://b.example"];

test("parseOrigins drops blanks, wildcard and null", () => {
  assert.deepEqual(parseOrigins(" https://a.example, ,*,null,https://b.example "), ALLOWED);
  assert.deepEqual(parseOrigins(undefined), []);
  assert.deepEqual(parseOrigins(""), []);
});

test("allowed origin is reflected, never a wildcard", () => {
  const h = corsHeaders(from("https://a.example"), { allowedOrigins: ALLOWED });
  assert.equal(h["Access-Control-Allow-Origin"], "https://a.example");
  assert.equal(h.Vary, "Origin");
});

test("unlisted, missing and null origins get Vary only", () => {
  for (const origin of ["https://evil.example", undefined, "null"]) {
    const h = corsHeaders(from(origin), { allowedOrigins: [...ALLOWED, "null"] });
    assert.equal(h["Access-Control-Allow-Origin"], undefined);
    assert.equal(h.Vary, "Origin");
  }
});

test("empty allowlist allows nothing; a comma string works", () => {
  assert.equal(
    corsHeaders(from("https://a.example"), {})["Access-Control-Allow-Origin"],
    undefined,
  );
  assert.equal(
    corsHeaders(from("https://b.example"), {
      allowedOrigins: "https://a.example, https://b.example",
    })["Access-Control-Allow-Origin"],
    "https://b.example",
  );
});

test("optional headers appear only when requested", () => {
  const minimal = corsHeaders(from("https://a.example"), { allowedOrigins: ALLOWED });
  assert.deepEqual(Object.keys(minimal).sort(), ["Access-Control-Allow-Origin", "Vary"]);
  const full = corsHeaders(from("https://a.example"), {
    allowedOrigins: ALLOWED,
    methods: "GET",
    allowHeaders: "Authorization",
    exposeHeaders: "x-cache",
    maxAge: 60,
  });
  assert.equal(full["Access-Control-Allow-Methods"], "GET");
  assert.equal(full["Access-Control-Allow-Headers"], "Authorization");
  assert.equal(full["Access-Control-Expose-Headers"], "x-cache");
  assert.equal(full["Access-Control-Max-Age"], "60");
});

test("preflight: 204, no body, allowlist honoured", async () => {
  const ok = preflight(from("https://a.example", "OPTIONS"), { allowedOrigins: ALLOWED });
  assert.equal(ok.status, 204);
  assert.equal(await ok.text(), "");
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://a.example");
  assert.equal(ok.headers.get("access-control-allow-headers"), "Authorization, Content-Type");
  const no = preflight(from("https://evil.example", "OPTIONS"), { allowedOrigins: ALLOWED });
  assert.equal(no.status, 204);
  assert.equal(no.headers.get("access-control-allow-origin"), null);
});

test("onlyWhenAllowed: optional headers go to allowlisted origins only", () => {
  const opts = {
    allowedOrigins: ALLOWED,
    methods: "GET, OPTIONS",
    allowHeaders: "Accept",
    exposeHeaders: "x-cache",
    maxAge: 60,
    onlyWhenAllowed: true,
  };
  const allowed = corsHeaders(from("https://a.example"), opts);
  assert.equal(allowed["Access-Control-Allow-Origin"], "https://a.example");
  assert.equal(allowed["Access-Control-Allow-Methods"], "GET, OPTIONS");
  assert.equal(allowed["Access-Control-Max-Age"], "60");
  for (const origin of ["https://evil.example", undefined, "null"]) {
    const h = corsHeaders(from(origin), opts);
    assert.deepEqual(Object.keys(h), ["Vary"]);
  }
  // Default (false) keeps v2.0.0 behaviour for everyone.
  const dflt = corsHeaders(from("https://evil.example"), { ...opts, onlyWhenAllowed: false });
  assert.equal(dflt["Access-Control-Allow-Methods"], "GET, OPTIONS");
});
