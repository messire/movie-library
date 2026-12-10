// Native end-to-end check (#17): the REAL desktop app (Tauri + WebView2 on Windows), driven
// through its UI, with the real Rust backend, SQLite, file system and local network.
//
//   UI (WebView2) → Tauri commands → Rust (library, HTTP engine, torrents, SQLite) → disk/loopback
//
// Isolation: everything lives in a fresh temporary folder: app data (MOVIE_LIBRARY_DATA_DIR),
// the WebView2 profile (WEBVIEW2_USER_DATA_FOLDER), a test library with dummy video files and the
// download folder. Network: only 127.0.0.1 fixtures (crates/ml-torrent/examples/native_fixtures.rs:
// HTTP server with Range, a slow file, a tracker and a local seeder). The user's library, queue
// and settings are never touched; no external torrents.
//
// Nothing is stubbed: the native OS dialogs (folder/file pickers and the yes/no confirmation) are
// the real Windows ones, answered through UI Automation by e2e/native-dialog.ps1 (it types the
// prepared test path, or presses the confirming button). Download steps refuse to run unless the
// download folder was first switched to the temp folder.
//
// Usage (from app/, Windows, after `npx tauri build` and
//   `cargo build --release -p ml-torrent --example native_fixtures`):
//   node e2e/native.cjs            # writes docs/ui/native/results.json and screenshots
//   node e2e/native.cjs --keep     # leave the temp folder for inspection
// The WebView is driven over the Chrome DevTools Protocol (WebView2 remote debugging on
// 127.0.0.1:9333) with Playwright's connectOverCDP.
const { chromium } = require("playwright");
const { spawn, execSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const APP = path.join(__dirname, "..");
const ROOT = path.join(APP, "..");
const OUT = path.join(ROOT, "docs", "ui", "native");
const WIN = process.platform === "win32";
const EXE = process.env.ML_EXE || path.join(ROOT, "target", "release", WIN ? "movie-library.exe" : "movie-library");
const FIXTURES = path.join(ROOT, "target", "release", "examples", WIN ? "native_fixtures.exe" : "native_fixtures");
const DIALOG = path.join(__dirname, "native-dialog.ps1");
const CDP_PORT = 9333;
const KEEP = process.argv.includes("--keep");

const results = [];
const t0 = Date.now();
async function step(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - started, detail: detail ?? undefined });
    console.log(`✓ ${name}${detail ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - started, error: String(e?.message ?? e).split("\n")[0] });
    console.log(`✗ ${name}\n    ${String(e?.message ?? e).split("\n")[0]}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, timeout = 30000, every = 300) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(every);
  }
  throw new Error(`timed out: ${what}${last instanceof Error ? ` (${last.message.split("\n")[0]})` : ""}`);
}

function startFixtures(dir) {
  const p = spawn(FIXTURES, [dir], { stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((resolve, reject) => {
    let buf = "";
    const t = setTimeout(() => reject(new Error("fixtures did not start")), 60000);
    p.stdout.on("data", (d) => {
      buf += d;
      const nl = buf.indexOf("\n");
      if (nl >= 0) {
        clearTimeout(t);
        resolve({ proc: p, info: JSON.parse(buf.slice(0, nl)) });
      }
    });
    p.on("exit", (c) => reject(new Error(`fixtures exited ${c}`)));
  });
}

async function main() {
  if (!fs.existsSync(EXE)) throw new Error(`app not built: ${EXE} (run npx tauri build)`);
  if (!fs.existsSync(FIXTURES)) throw new Error(`fixtures not built: ${FIXTURES}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "ml-native-"));
  const dirs = Object.fromEntries(["data", "webview", "library", "downloads", "fixtures"].map((k) => [k, path.join(work, k)]));
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(path.join(dirs.library, "Классика"), { recursive: true });
  // Dummy "videos": the library only looks at names and extensions.
  fs.writeFileSync(path.join(dirs.library, "Тестовый фильм (1999).mkv"), Buffer.alloc(4096, 1));
  fs.writeFileSync(path.join(dirs.library, "Классика", "Второй фильм (1975).avi"), Buffer.alloc(4096, 2));
  fs.mkdirSync(OUT, { recursive: true });

  const { proc: fixtures, info: fx } = await startFixtures(dirs.fixtures);
  console.log(`fixtures: ${JSON.stringify(fx)}`);
  const app = spawn(EXE, [], {
    env: {
      ...process.env,
      MOVIE_LIBRARY_DATA_DIR: dirs.data,
      WEBVIEW2_USER_DATA_FOLDER: dirs.webview,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const appLog = [];
  app.stdout.on("data", (d) => appLog.push(String(d)));
  app.stderr.on("data", (d) => appLog.push(String(d)));

  let browser;
  let page;
  const shot = async (name) => {
    try {
      await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    } catch {
      /* screenshots are best effort */
    }
  };
  try {
    await step("app starts and its WebView2 accepts automation", async () => {
      browser = await until("CDP endpoint", () => chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`).catch(() => null), 60000, 1000);
      page = await until("app page", () => browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith("about:")), 30000);
      await page.getByRole("navigation", { name: "Разделы" }).waitFor({ timeout: 30000 });
      const info = await page.evaluate(() => ({ url: location.href, backend: document.documentElement.dataset.backend ?? null, tauri: typeof window.__TAURI_INTERNALS__ }));
      if (info.backend === "mock") throw new Error("this is the demo build, not the app");
      if (info.tauri !== "object") throw new Error("no Tauri bridge");
      return info;
    });
    if (!page) throw new Error("no page");
    page.setDefaultTimeout(15000);
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    // Native OS dialogs: Tauri 2 freezes its IPC bridge in the page (__TAURI_INTERNALS__.invoke,
    // window.ipc.postMessage are read-only and fetch is not used), so the dialogs can't be stubbed
    // there. The REAL Windows dialog is answered instead, through UI Automation
    // (e2e/native-dialog.ps1): start the answer, then click the button that opens the dialog.
    const answerDialog = (kind, value = "") => {
      const answer = new Promise((resolve, reject) => {
        const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", DIALOG], {
          env: { ...process.env, ML_PID: String(app.pid), ML_KIND: kind, ML_VALUE: value },
          stdio: ["ignore", "pipe", "pipe"],
        });
        let out = "";
        p.stdout.on("data", (d) => (out += d));
        p.stderr.on("data", (d) => (out += d));
        p.on("exit", (c) => (c === 0 ? resolve(out.trim()) : reject(new Error(`native dialog (${kind}): ${out.trim().split("\n")[0] || `exit ${c}`}`))));
      });
      answer.catch(() => {}); // awaited by the step; never an unhandled rejection if the click fails first
      return answer;
    };
    const nav = (name) => page.getByRole("navigation", { name: "Разделы" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
    const noAlert = async () => {
      const alerts = await page.getByRole("alert").allInnerTexts();
      const bad = alerts.filter((t) => t.trim() && !/Сохранено/.test(t));
      if (bad.length) throw new Error(`error shown: ${bad.join(" | ")}`);
    };
    await step("native dialogs answered through UI Automation (no stub in the page)", async () => {
      if (!WIN) throw new Error("the dialog helper is Windows-only");
      if (!fs.existsSync(DIALOG)) throw new Error(`missing ${DIALOG}`);
    });

    // ── Library ────────────────────────────────────────────────────────────────────────────
    await step("library: add a folder (real scan of the temp folder)", async () => {
      await nav("Библиотека");
      const answered = answerDialog("open", dirs.library);
      await page.getByRole("button", { name: "Добавить папку" }).first().click();
      await answered;
      await page.getByText("Тестовый фильм").first().waitFor();
      await page.getByText("Второй фильм").first().waitFor();
      await noAlert();
      if (!fs.existsSync(path.join(dirs.data, "library.db"))) throw new Error("no library.db in the temp data folder");
      await shot("01-library-added");
      return "2 movies listed; library.db in the temp folder";
    });
    await step("library: rescan finds a new file", async () => {
      fs.writeFileSync(path.join(dirs.library, "Новый фильм (2020).mkv"), Buffer.alloc(2048, 3));
      await page.getByRole("button", { name: "Обновить" }).first().click();
      await page.getByText("Новый фильм").first().waitFor();
      await noAlert();
    });
    await step("library: edit a movie, saved in SQLite (survives a page reload)", async () => {
      await page.getByText("Тестовый фильм").first().click();
      const insp = page.getByRole("complementary", { name: "Фильм" });
      await insp.getByLabel("Название").fill("Тестовый фильм — правка");
      await insp.getByLabel("Год").fill("2001");
      await insp.getByLabel("Комментарий").fill("сквозная проверка");
      await insp.getByRole("button", { name: "Сохранить" }).click();
      await until("saved", async () => (await insp.getByText("Есть несохранённые изменения").count()) === 0);
      await noAlert();
      await page.reload();
      await page.getByRole("navigation", { name: "Разделы" }).waitFor();
      await page.getByText("Тестовый фильм — правка").first().click();
      const year = await page.getByRole("complementary", { name: "Фильм" }).getByLabel("Год").inputValue();
      if (year !== "2001") throw new Error(`year after reload: ${year}`);
      await shot("02-library-edited");
    });
    await step("library: open and show in folder (test file; opens the system handler / Explorer)", async () => {
      const insp = page.getByRole("complementary", { name: "Фильм" });
      await insp.getByRole("button", { name: "Показать в папке" }).click();
      await sleep(800);
      await noAlert();
      await insp.getByRole("button", { name: "Открыть" }).click();
      await sleep(800);
      await noAlert();
      return "no error from reveal_movie/open_movie";
    });

    // Downloads must land in the temp folder, never in the default (the user's real Downloads).
    let downloadsIsolated = false;
    const isolated = () => {
      if (!downloadsIsolated) throw new Error("skipped: the download folder was not switched to the temp folder");
    };
    // ── Download settings ─────────────────────────────────────────────────────────────────
    await step("settings: change and save (persist after reload)", async () => {
      await nav("Загрузки");
      await page.getByRole("button", { name: "Настройки загрузок" }).click();
      const answered = answerDialog("open", dirs.downloads);
      await page.getByRole("button", { name: "Выбрать" }).click();
      await answered;
      await until("dir chosen", async () => (await page.getByLabel("Папка для загрузок").inputValue()) === dirs.downloads);
      await page.getByLabel("Одновременно").fill("2");
      await page.getByLabel("Соединений на файл").fill("4");
      await page.getByRole("button", { name: "Сохранить" }).click();
      await page.getByText("Сохранено.").waitFor();
      await page.reload();
      await page.getByRole("navigation", { name: "Разделы" }).waitFor();
      await nav("Загрузки");
      await page.getByRole("button", { name: "Настройки загрузок" }).click();
      const got = { dir: await page.getByLabel("Папка для загрузок").inputValue(), max: await page.getByLabel("Одновременно").inputValue(), conns: await page.getByLabel("Соединений на файл").inputValue() };
      if (got.dir !== dirs.downloads || got.max !== "2" || got.conns !== "4") throw new Error(JSON.stringify(got));
      await page.getByRole("button", { name: "Настройки загрузок" }).click();
      downloadsIsolated = true;
      return got;
    });

    const row = (text) => page.locator("li, tr, [role=listitem], [role=row]").filter({ hasText: text }).last();
    const statusOf = async (text) => (await row(text).innerText()).replace(/\s+/g, " ");

    // ── HTTP ──────────────────────────────────────────────────────────────────────────────
    await step("http: download from the local server, file on disk with the right size", async () => {
      isolated();
      await page.getByLabel("Ссылка на файл или magnet").first().fill(fx.httpUrl);
      await page.getByRole("button", { name: "Скачать" }).first().click();
      await until("http completed", async () => /Готово/.test(await statusOf("Fixture Movie")), 90000, 500);
      const file = path.join(dirs.downloads, fx.httpName);
      const size = fs.existsSync(file) ? fs.statSync(file).size : -1;
      if (size !== fx.httpSize) throw new Error(`file size ${size}, expected ${fx.httpSize}`);
      await shot("03-http-done");
      return `${size} bytes`;
    });
    await step("auto-import: the finished video appears in the library", async () => {
      await nav("Библиотека");
      await page.getByText("Fixture Movie").first().waitFor({ timeout: 20000 });
    });

    // ── Pause / resume ────────────────────────────────────────────────────────────────────
    await step("http: pause and resume a slow download, then it completes", async () => {
      isolated();
      await nav("Загрузки");
      await page.getByLabel("Ссылка на файл или magnet").first().fill(fx.slowUrl);
      await page.getByRole("button", { name: "Скачать" }).first().click();
      await until("slow running", async () => /Загружается/.test(await statusOf("Fixture Slow")), 30000);
      await sleep(1500);
      await row("Fixture Slow").getByRole("button", { name: "Пауза" }).click();
      await until("paused", async () => /Пауза/.test(await statusOf("Fixture Slow")), 15000);
      const a = await statusOf("Fixture Slow");
      await sleep(2500);
      const b = await statusOf("Fixture Slow");
      const bytes = (s) => (s.match(/[\d.]+ [КМГ]?Б из/) || [""])[0];
      if (bytes(a) !== bytes(b)) throw new Error(`bytes moved while paused: ${bytes(a)} → ${bytes(b)}`);
      await shot("04-paused");
      await row("Fixture Slow").getByRole("button", { name: "Продолжить" }).click();
      await until("slow completed", async () => /Готово/.test(await statusOf("Fixture Slow")), 120000, 1000);
      const size = fs.statSync(path.join(dirs.downloads, fx.slowName)).size;
      return `${size} bytes after resume`;
    });

    // ── Torrent ───────────────────────────────────────────────────────────────────────────
    await step("torrent: .torrent from the local tracker/seeder completes", async () => {
      isolated();
      const answered = answerDialog("open", fx.torrentPath);
      await page.getByRole("button", { name: "Открыть .torrent" }).first().click();
      await answered;
      await until("torrent completed", async () => /Готово/.test(await statusOf("Fixture Torrent")), 120000, 1000);
      const file = path.join(dirs.downloads, fx.torrentName);
      const size = fs.existsSync(file) ? fs.statSync(file).size : -1;
      if (size !== fx.torrentSize) throw new Error(`file size ${size}, expected ${fx.torrentSize}`);
      await shot("05-torrent-done");
      return `${size} bytes`;
    });

    // ── Removing ──────────────────────────────────────────────────────────────────────────
    await step("downloads: remove with the file (confirmed) deletes it from disk", async () => {
      const confirmed = answerDialog("ask");
      await row("Fixture Movie").getByRole("button", { name: "Убрать из списка" }).click();
      await confirmed;
      await until("row gone", async () => (await page.locator("li, tr, [role=listitem]").filter({ hasText: "Fixture Movie" }).count()) === 0, 15000);
      await until("file deleted", async () => !fs.existsSync(path.join(dirs.downloads, fx.httpName)), 10000);
    });
    await step("library: remove the folder closes the inspector (#15), files stay on disk", async () => {
      await nav("Библиотека");
      await page.getByText("Второй фильм").first().click();
      await page.getByRole("complementary", { name: "Фильм" }).waitFor();
      const confirmed = answerDialog("ask");
      await page.getByRole("button", { name: `Убрать папку ${dirs.library}` }).first().click();
      await confirmed;
      await until("inspector closed", async () => (await page.getByRole("complementary", { name: "Фильм" }).count()) === 0, 10000);
      if (await page.getByText("Второй фильм").count()) throw new Error("movie still listed");
      if (!fs.existsSync(path.join(dirs.library, "Классика", "Второй фильм (1975).avi"))) throw new Error("file was deleted from disk");
      await shot("06-folder-removed");
    });
    await step("no uncaught errors in the WebView", async () => {
      if (pageErrors.length) throw new Error(pageErrors.join(" | "));
    });
  } finally {
    try {
      await browser?.close();
    } catch {
      /* ignore */
    }
    app.kill();
    fixtures.kill();
    await sleep(1500);
    const commit = (() => {
      try {
        return execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();
      } catch {
        return null;
      }
    })();
    const report = {
      level: "native: real app (Tauri + WebView2) + Rust backend + SQLite + file system + loopback network; real native OS dialogs answered through UI Automation",
      commit,
      platform: `${os.type()} ${os.release()} ${os.arch()}`,
      exe: EXE,
      date: new Date().toISOString(),
      seconds: Math.round((Date.now() - t0) / 1000),
      passed: results.filter((r) => r.ok).length,
      total: results.length,
      results,
      appLog: appLog.join("").split("\n").filter(Boolean).slice(-40),
    };
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(`\n${report.passed}/${report.total} passed (${report.seconds}s), report: docs/ui/native/results.json`);
    if (!KEEP) fs.rmSync(work, { recursive: true, force: true });
    else console.log(`kept: ${work}`);
    process.exitCode = report.passed === report.total ? 0 : 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
