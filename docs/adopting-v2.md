# Adopting worker-meta-kit v2

v2 adds two modules, `auth.js` and `cors.js`, and a few additive helpers in
`envelope.js`. Nothing from v1 changed shape: `handleMeta()` and `notify()`
return exactly what they did, and the `/_meta` and envelope contracts are
untouched. A Worker that does nothing keeps working, and a Worker moves only
when its own repo changes.

## The rules

1. **Pin an exact version.** Vendor files from one release tag, for example
   `v2.1.0`, never from `main`. Put the tag in the commit message that adds
   them. Each module carries its version on its second line.
2. **Opt in per Worker.** There is no shared runtime and no registry. Fixing
   a problem in the kit means a new release; each Worker then adopts it in
   its own pull request, after its own tests, when its owner chooses.
3. **Verify the copy.** The release manifest lists a SHA-256 for every file.
   Run `scripts/verify_vendored.py` in the Worker's CI to prove its copies
   are byte-identical to the pinned release.
4. **Change the kit first.** Never edit a vendored copy in place. Fix it
   here, cut a release, re-vendor.

## What each module does

| File | Contract |
| --- | --- |
| `auth.js` | Bearer check before any change, constant-time compare, fail closed on an unset secret, one identical 401 |
| `cors.js` | Reflect an allowlisted origin only, always `Vary: Origin`, no wildcard, optional headers only when asked for; `onlyWhenAllowed: true` (v2.1.0) sends them to allowlisted origins only |
| `meta.js` | `GET <prefix>/_meta`, six base fields, additive only (unchanged from v1) |
| `envelope.js` | Four-level alert envelope, binding then URL then console, never throws; adds `buildEnvelope()` and `notifyFailure()` |

## Moving a Worker onto v2

1. Download `worker-meta-kit-2.1.0.tar.gz` and its manifest from the release
   (or the workflow artifact for the tag) and check the archive hash.
2. Copy only the files you use into `src/`, for example `auth.js`.
3. Replace the Worker's own copy of that logic with the kit call. Keep the
   existing response bodies, status codes and headers; where a v2 default
   differs (the 401 headers, for instance), say so in the pull request.
4. Add a test that a request without the token changes nothing, and that an
   unset secret rejects everything.
5. Add the verify step to CI:

   ```bash
   python3 scripts/verify_vendored.py \
     --manifest worker-meta-kit-2.1.0.release-manifest.json \
     --dir src --file auth.js --file cors.js
   ```

6. Deploy the Worker the way it is always deployed. Nothing about the kit
   deploys a Worker.

## Rolling back

Re-vendor the previous tag's files and run the Worker's checks. Because each
Worker pins its own version, one bad release only affects Workers that chose
to adopt it.

## Behaviour notes

- `readBearer()` requires the `Bearer` scheme. A bare `Authorization` value
  that earlier hand-written checks tolerated is rejected.
- `safeEqual()` hashes both values first, so it does not leak the length of
  the secret the way an early-return comparison does.
- `parseOrigins()` drops `*` and `null` so a misconfigured variable cannot
  switch the allowlist off.
- Read request bodies inside the `requireAuth()` callback, not before it.
