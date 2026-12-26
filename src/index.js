/**
 * index.js :: the minimal Worker this template ships running.
 *
 * Routes and all four contracts (meta, envelope, auth, CORS):
 *   GET /             hello, points at /_meta
 *   GET /health       the boring liveness answer
 *   GET /boom         fails on purpose, emits a failure envelope, returns 500
 *   POST /admin/reset clears the in-memory demo counter; Bearer ADMIN_TOKEN
 *                     required, checked before anything is changed
 *   GET /_meta        answered by handleMeta before any routing
 *
 * Deploy it untouched with `wrangler deploy`, then:
 *   curl https://<your-worker>.workers.dev/_meta
 *   curl https://<your-worker>.workers.dev/boom
 *   wrangler tail   (the envelope appears on the console tier until a
 *                    sink binding or NOTIFY_URL is configured)
 */

import { handleMeta } from "./meta.js";
import { notifyFailure } from "./envelope.js";
import { requireAuth } from "./auth.js";
import { corsHeaders, parseOrigins, preflight } from "./cors.js";

/**
 * The self-description the fleet reads. Keep it honest: the whole value
 * of /_meta is that it is generated from the same repo that deploys the
 * code, so it cannot drift the way a wiki does. When you add a route,
 * adding its line here is part of the change, not a follow-up.
 */
const META = {
  name: "worker-meta-kit-example",
  description:
    "Template example: self-documenting via /_meta, alerting via the fixed envelope",
  version: "2.1.0",
  endpoints: [
    { method: "GET", path: "/", description: "Hello; points at /_meta" },
    { method: "GET", path: "/health", description: "Liveness" },
    {
      method: "GET",
      path: "/boom",
      description: "Deliberate failure; emits a failure envelope",
    },
    {
      method: "POST",
      path: "/admin/reset",
      description: "Clear the demo counter; Bearer ADMIN_TOKEN required",
    },
  ],
  source: "https://github.com/AtlasReaper311/worker-meta-kit",
};

function json(status, data, headers = {}) {
  return Response.json(data, { status, headers });
}

// Demo state for the guarded route below. Per isolate, so it is only a
// stand-in for the real thing a guarded route would change (a KV key, a
// D1 row, a cache entry).
let rootHits = 0;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // One line, before routing. Suffix matching inside the module means
    // this works identically behind a route prefix or a bare
    // workers.dev hostname.
    const meta = handleMeta(url, META);
    if (meta) return meta;

    // CORS for the guarded admin route only; the template's public routes
    // keep their v1 headers. ALLOWED_ORIGINS is a comma-separated var.
    const cors = { allowedOrigins: parseOrigins(env.ALLOWED_ORIGINS) };
    if (request.method === "OPTIONS" && url.pathname === "/admin/reset") {
      return preflight(request, { ...cors, methods: "POST, OPTIONS" });
    }

    if (request.method === "POST" && url.pathname === "/admin/reset") {
      // Authenticate first, change second. requireAuth only runs the
      // callback once the bearer token matches; with ADMIN_TOKEN unset it
      // rejects everything.
      return requireAuth(
        request,
        env.ADMIN_TOKEN,
        () => {
          const cleared = rootHits;
          rootHits = 0;
          return json(200, { ok: true, cleared }, corsHeaders(request, cors));
        },
        { headers: corsHeaders(request, cors) },
      );
    }

    if (url.pathname === "/" || url.pathname === "") {
      rootHits += 1;
      return json(200, {
        hello: "from worker-meta-kit",
        try: ["/_meta", "/health", "/boom"],
      });
    }

    if (url.pathname === "/health") {
      return json(200, { ok: true, name: META.name, version: META.version });
    }

    if (url.pathname === "/boom") {
      try {
        // Stand-in for the real work that can fail: an upstream fetch, a
        // storage write, a parse. It fails every time so the alert path
        // is demonstrable on demand.
        throw new Error("demonstration failure: the upstream said no");
      } catch (err) {
        // waitUntil, not await: the visitor gets the 500 immediately and
        // delivery happens after the response. An alert about a failure
        // must never slow the failure down.
        notifyFailure(env, ctx, err, {
          title: "boom endpoint failed (as designed)",
          fields: {
            path: url.pathname,
            method: request.method,
            colo: (request.cf && request.cf.colo) || "unknown",
          },
        });
        return json(500, { ok: false, error: err.message });
      }
    }

    return json(404, { ok: false, error: "no such route; see /_meta" });
  },
};
