# Release process

`worker-meta-kit` is distributed as a GitHub template repository and as a GitHub Release artifact. It is intentionally not published to npm.

The package stays marked as private so an accidental registry publish fails before leaving the repository.

## Version source

The release version is declared in:

- `VERSION`;
- `package.json`;
- the example Worker `META.version` in `src/index.js`;
- the README version badge;
- the version on the second line of `src/auth.js`, `src/cors.js`, `src/envelope.js` and `src/meta.js`.

`npm test` fails if any of these disagree.

All version declarations must move together in the same pull request.

## Build

Run:

```bash
npm run check
python3 -m py_compile scripts/build_release.py
npm run release:pack
git diff --check
```

The release artifact contains the vendorable source modules (`auth.js`, `cors.js`, `envelope.js`, `meta.js`), `scripts/verify_vendored.py`, the adoption guide, the deployable example Worker, the sink-adaptation guide, Worker configuration, licence, package metadata, and a release manifest with SHA-256 fingerprints.

## Publish

Create an annotated tag that matches `VERSION`, for example:

```bash
git tag -a v1.0.0 -m "worker-meta-kit v1.0.0"
git push origin v1.0.0
```

The release workflow validates the template again and uploads the deterministic archive as a short-retention workflow artifact.

Manual `workflow_dispatch` is available for building an artifact from an existing tag, but it must use a tag in the form `v<version>`.

After reviewing the workflow artifact, publish the GitHub Release explicitly:

```bash
gh release create v1.0.0 reports/release/* \
  --title "worker-meta-kit v1.0.0" \
  --notes-file reports/release/worker-meta-kit-1.0.0.release-manifest.json \
  --verify-tag
```

## What a merge or a tag does

Merging a pull request runs the `check` workflow only. Pushing a `v*` tag runs the release workflow, which builds the archive and uploads it as a 30-day workflow artifact with `contents: read`. Neither step creates a GitHub Release or deploys any Worker. The `gh release create` command above is a separate, manual step. Consuming Workers pin a tag and move in their own pull requests; see `docs/adopting-v2.md`.

## Rollback

Consumers either create from the template or vendor individual files. To roll back, replace the copied files with the previous release artifact and re-run the consuming Worker's own syntax, preview, and deployment checks.
