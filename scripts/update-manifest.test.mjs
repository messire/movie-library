// node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildManifest, compareVersions, isNewer } from "./update-manifest.mjs";

test("semver order of releases and previews", () => {
  assert.equal(compareVersions("1.1.0", "1.0.9"), 1);
  assert.equal(compareVersions("1.1.0", "1.1.0-preview.3"), 1);
  assert.equal(compareVersions("1.1.0-preview.10", "1.1.0-preview.9"), 1);
  assert.equal(compareVersions("1.2.0-preview.1", "1.1.0"), 1);
  assert.equal(compareVersions("v1.0.0", "1.0.0"), 0);
  assert.throws(() => compareVersions("1.0", "1.0.0"));
});

test("the Preview channel only moves forward", () => {
  assert.equal(isNewer({ version: "1.1.0-preview.1" }, null), true);
  assert.equal(isNewer({ version: "1.1.0-preview.2" }, { version: "1.1.0-preview.1" }), true);
  // a stable release newer than the last preview takes over the channel
  assert.equal(isNewer({ version: "1.1.0" }, { version: "1.1.0-preview.2" }), true);
  // a stable hotfix of an older line does not replace a newer preview
  assert.equal(isNewer({ version: "1.0.1" }, { version: "1.1.0-preview.2" }), false);
  assert.equal(isNewer({ version: "1.1.0" }, { version: "1.1.0" }), false);
});

test("manifest of a release with both installers", () => {
  const files = [
    "Movie-Library_1.1.0-preview.1_x64-setup.exe",
    "Movie-Library_1.1.0-preview.1_x64-setup.exe.sig",
    "Movie-Library_1.1.0-preview.1_x64_en-US.msi",
    "Movie-Library_1.1.0-preview.1_x64_en-US.msi.sig",
    "SHA256SUMS.txt",
  ];
  const m = buildManifest({
    version: "1.1.0-preview.1",
    tag: "v1.1.0-preview.1",
    files,
    read: (f) => `sig of ${f}\n`,
    notes: "notes",
    date: new Date("2026-12-14T10:00:00.123Z"),
  });
  assert.equal(m.version, "1.1.0-preview.1");
  assert.equal(m.pub_date, "2026-12-14T10:00:00Z");
  assert.deepEqual(m.platforms["windows-x86_64"], m.platforms["windows-x86_64-nsis"]);
  assert.equal(
    m.platforms["windows-x86_64-msi"].url,
    "https://github.com/messire/movie-library/releases/download/v1.1.0-preview.1/Movie-Library_1.1.0-preview.1_x64_en-US.msi",
  );
  assert.equal(m.platforms["windows-x86_64-nsis"].signature, "sig of Movie-Library_1.1.0-preview.1_x64-setup.exe.sig");
});

test("missing signatures and spaces are errors", () => {
  const base = { version: "1.0.0", tag: "v1.0.0", read: () => "x" };
  assert.throws(() => buildManifest({ ...base, files: ["A_1.0.0_x64-setup.exe", "A_1.0.0_x64.msi", "A_1.0.0_x64.msi.sig"] }), /no signature/);
  assert.throws(
    () => buildManifest({ ...base, files: ["Movie Library_x64-setup.exe", "Movie Library_x64-setup.exe.sig", "a.msi", "a.msi.sig"] }),
    /space/,
  );
});
