#!/usr/bin/env node
// Update manifests (latest.json) for the Tauri updater, used by .github/workflows/release.yml.
// See docs/updates.md.
//
//   node scripts/update-manifest.mjs build --version 1.2.0 --tag v1.2.0 --dir dist-release \
//        --notes docs/release-notes.md --out dist-release/latest.json
//     Writes the manifest of a release from the signed installers in --dir
//     (*-setup.exe + .sig: NSIS, *.msi + .sig: MSI).
//
//   node scripts/update-manifest.mjs newer <candidate.json> [<current.json>]
//     Prints "yes" when the candidate announces a newer version than the current manifest
//     (or there is no current manifest), otherwise "no". Used to move the Preview channel
//     forward only.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

export const REPO = "messire/movie-library";

/** Semver precedence (https://semver.org/#spec-item-11); build metadata is ignored. */
export function compareVersions(a, b) {
  const parse = (v) => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim());
    if (!m) throw new Error(`not a semver version: ${v}`);
    return { core: m.slice(1, 4).map(Number), pre: m[4] ? m[4].split(".") : [] };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return Math.sign(x.core[i] - y.core[i]);
  if (!x.pre.length || !y.pre.length) return Math.sign(y.pre.length - x.pre.length);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) return Math.sign(Number(p) - Number(q));
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/**
 * The manifest of one release. `files` are the names in the release folder; `read` returns a
 * file's text (the .sig files). Installer names must not contain spaces (GitHub renames them).
 */
export function buildManifest({ version, tag, files, read, notes, date = new Date() }) {
  const pick = (test, what) => {
    const found = files.filter(test);
    if (found.length !== 1) throw new Error(`expected one ${what}, found ${found.length}: ${found.join(", ")}`);
    const name = found[0];
    if (/\s/.test(name)) throw new Error(`installer name has a space: ${name}`);
    if (!files.includes(`${name}.sig`)) throw new Error(`no signature for ${name} (is TAURI_SIGNING_PRIVATE_KEY set?)`);
    return {
      signature: read(`${name}.sig`).trim(),
      url: `https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`,
    };
  };
  const nsis = pick((f) => f.endsWith("-setup.exe"), "NSIS installer (*-setup.exe)");
  const msi = pick((f) => f.endsWith(".msi"), "MSI installer (*.msi)");
  return {
    version: version.replace(/^v/, ""),
    notes: notes ?? "",
    pub_date: date.toISOString().replace(/\.\d{3}Z$/, "Z"),
    platforms: {
      // An installed app looks for its own installer type first, then the plain target.
      "windows-x86_64-nsis": nsis,
      "windows-x86_64-msi": msi,
      "windows-x86_64": nsis,
    },
  };
}

/** Whether `candidate` should replace `current` (null: none yet) on a channel. */
export function isNewer(candidate, current) {
  return !current || compareVersions(candidate.version, current.version) > 0;
}

function args(list) {
  const out = {};
  for (let i = 0; i < list.length; i += 2) {
    if (!list[i].startsWith("--")) throw new Error(`unexpected argument ${list[i]}`);
    out[list[i].slice(2)] = list[i + 1];
  }
  return out;
}

function main([cmd, ...rest]) {
  if (cmd === "build") {
    const a = args(rest);
    for (const k of ["version", "tag", "dir", "out"]) if (!a[k]) throw new Error(`--${k} is required`);
    const manifest = buildManifest({
      version: a.version,
      tag: a.tag,
      files: readdirSync(a.dir),
      read: (f) => readFileSync(join(a.dir, f), "utf8"),
      notes: a.notes ? readFileSync(a.notes, "utf8").trim() : "",
    });
    writeFileSync(a.out, JSON.stringify(manifest, null, 2) + "\n");
    console.log(`wrote ${basename(a.out)} for ${manifest.version}`);
  } else if (cmd === "newer") {
    const [candidate, current] = rest;
    const read = (p) => (p && existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null);
    console.log(isNewer(read(candidate), read(current)) ? "yes" : "no");
  } else {
    throw new Error("usage: update-manifest.mjs build|newer …");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(1);
  }
}
