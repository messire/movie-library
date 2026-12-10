// Static checks of the presentation contract: only feature controllers and the platform layer
// may talk to Tauri, and no code branches on a specific theme or layout id.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

const all = files(SRC).filter((f) => !f.includes(`${join("src", "test")}`) && !f.includes(join("src", "demo")));
const rel = (f: string) => relative(SRC, f).replaceAll("\\", "/");
const PRESENTATION = /^(presentation|layouts|slots|themes|ui|appearance|shell)\//;

describe("presentation contract", () => {
  it("views, layouts and themes never import Tauri or call backend commands", () => {
    const offenders = all
      .filter((f) => PRESENTATION.test(rel(f)))
      .filter((f) => {
        const src = readFileSync(f, "utf8");
        const valueImportOfApi = /^import\s+(?!type\b)[^;]*from\s+["'](\.\.\/)+api["']/m.test(src);
        return src.includes("@tauri-apps/") || valueImportOfApi || /\binvoke\(/.test(src);
      })
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("only features/ and platform/ reach the backend", () => {
    const users = all.filter((f) => /from\s+["']@tauri-apps\//.test(readFileSync(f, "utf8"))).map(rel);
    for (const u of users) expect(u).toMatch(/^(features|platform)\/|^api\.ts$/);
  });

  it("no code compares against concrete theme or layout ids outside the registries", () => {
    const offenders = all
      .filter((f) => !/\/(registry|index)\.tsx?$/.test(rel(f)) && !rel(f).startsWith("themes/") && !rel(f).startsWith("layouts/"))
      .filter((f) => /(theme|layout)(\.def)?(\.id)?\s*[!=]==\s*["'](?!(string|number|boolean|object|undefined|function)["'])/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });
});
