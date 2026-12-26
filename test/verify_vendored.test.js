import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const py = (args) => spawnSync("python3", ["-I", ...args], { encoding: "utf8" });

test("verify_vendored: matches a release, catches edits and strangers", () => {
  const work = mkdtempSync(join(tmpdir(), "wmk-"));
  const out = join(work, "release");
  const built = py([join(root, "scripts/build_release.py"), "--output-dir", out]);
  assert.equal(built.status, 0, built.stderr);
  const manifest = join(out, readdirSync(out).find((f) => f.endsWith("release-manifest.json")));

  const vendored = join(work, "src");
  spawnSync("mkdir", ["-p", vendored]);
  for (const f of ["auth.js", "cors.js"]) copyFileSync(join(root, "src", f), join(vendored, f));

  const run = (...files) =>
    py([
      join(root, "scripts/verify_vendored.py"),
      "--manifest", manifest,
      "--dir", vendored,
      ...files.flatMap((f) => ["--file", f]),
    ]);

  assert.equal(run("auth.js", "cors.js").status, 0);
  assert.equal(run("missing.js").status, 1);
  assert.equal(run("envelope.js").status, 1, "listed in release but not vendored");

  writeFileSync(join(vendored, "auth.js"), "// edited\n", { flag: "a" });
  const bad = run("auth.js");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /auth\.js: differs from release 2\.1\.0/);
});
