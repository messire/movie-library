// Browser smoke over the integration matrix (#9).
//
// Level of verification: the PRODUCTION UI bundle (vite build --mode demo → dist-demo, served by
// vite preview; marked html[data-backend=mock]) in Chromium against the in-memory MOCK backend
// (src/demo/mockBackend.ts). It checks rendering, real reachability of actions, measured contrast,
// layout defects and front-end behaviour; it does NOT exercise the Rust backend, the file system
// or the network (see docs/ui/integration-report.md for the native checks).
//
// Usage (from app/):  npm run e2e            # all checks + screenshots into docs/ui/matrix/
//                     npm run e2e -- --no-shots
//                     npm run e2e -- --server=dev       # Vite dev server instead of the bundle
//                     npm run e2e -- --only=ms-min      # some groups (see `want` below)
// Needs Chromium for Playwright once: npx playwright install chromium
// (or set PW_CHROMIUM to a Chromium executable).
const { chromium } = require("playwright");
const { reachability, contrastAudit, stateAudit, failures: contrastFailures } = require("./checks.cjs");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const APP = path.join(__dirname, "..");
const OUT = path.join(APP, "..", "docs", "ui", "matrix");
const PORT = 1431;
const BASE = `http://localhost:${PORT}`;
const SHOTS = !process.argv.includes("--no-shots");
const DEV = process.argv.includes("--server=dev");
// --only=group[,group]: run some groups (matrix-desktop, matrix-min, matrix-wide, extras, ms-min, behaviour).
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const want = (g) => !ONLY.length || ONLY.includes(g);

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3).split(",").filter(Boolean);
const ALL_LAYOUTS = ["media-station", "cinema", "archive", "showcase"];
const ALL_THEMES = ["arctic", "midnight-cinema", "noir", "cyberpunk", "synthwave", "retro-vhs", "rpg", "ronin", "corsair", "solarpunk"];
// --layouts=a,b / --themes=x,y narrow the matrix while debugging (results.json is not written then).
const LAYOUTS = arg("layouts").length ? arg("layouts") : ALL_LAYOUTS;
const THEMES = arg("themes").length ? arg("themes") : ALL_THEMES;
const PARTIAL = LAYOUTS.length < ALL_LAYOUTS.length || THEMES.length < ALL_THEMES.length;
const STATES = ["В очереди", "Поиск метаданных", "Загружается", "Пауза", "Ошибка", "Готово", "Готово, раздаётся"];
const SIZES = { min: [800, 500], desktop: [1280, 800], wide: [1920, 1080] };

const results = [];
let failures = 0;
function record(name, problems, extra = {}) {
  results.push({ name, ok: problems.length === 0, problems, ...extra });
  if (problems.length) {
    failures++;
    console.log(`✗ ${name}\n    ${problems.join("\n    ")}`);
  } else console.log(`✓ ${name}`);
}

async function startServer() {
  const viteBin = path.join(APP, "node_modules", "vite", "bin", "vite.js");
  if (!DEV) {
    // Production bundle of the demo build (same code as the app, mock backend instead of Tauri).
    const { status } = require("node:child_process").spawnSync(process.execPath, [viteBin, "build", "--mode", "demo", "--outDir", "dist-demo", "--logLevel", "warn"], { cwd: APP, stdio: "inherit" });
    if (status !== 0) throw new Error("demo build failed");
  }
  const args = DEV ? [viteBin, "--mode", "demo", "--port", String(PORT), "--strictPort"] : [viteBin, "preview", "--outDir", "dist-demo", "--port", String(PORT), "--strictPort"];
  const vite = spawn(process.execPath, args, { cwd: APP, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("vite did not start")), 30000);
    vite.stdout.on("data", (d) => String(d).includes("Local") && (clearTimeout(t), resolve()));
    vite.on("exit", (c) => reject(new Error(`vite exited ${c}`)));
  });
  return vite;
}

async function open(browser, { layout = "media-station", theme = "arctic", density = "standard", animations = true, size = "desktop", query = "?frozen", reducedMotion = "no-preference", init } = {}) {
  const [width, height] = SIZES[size];
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
  await page.addInitScript(
    ([prefs, init]) => {
      if (init) new Function(init)();
      if (!sessionStorage.getItem("seeded")) {
        sessionStorage.setItem("seeded", "1");
        if (prefs) localStorage.setItem("ml.appearance.v1", prefs);
      }
    },
    [JSON.stringify({ layout, theme, density, animations }), init ?? null],
  );
  await page.goto(BASE + "/" + query);
  await page.waitForSelector(`html[data-theme]`);
  await page.getByRole("navigation", { name: "Разделы" }).waitFor();
  await page.waitForTimeout(300);
  return { page, errors };
}

const navTo = (page, name) => page.getByRole("navigation", { name: "Разделы" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();

/** Generic defect checks for whatever is on screen. */
async function inspect(page, required) {
  return page.evaluate(
    ({ required }) => {
      const problems = [];
      const vw = innerWidth;
      const doc = document.scrollingElement;
      if (doc.scrollWidth > vw + 1) problems.push(`page scrolls sideways: ${doc.scrollWidth}px > ${vw}px`);
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
      };
      const name = (el) => (el.getAttribute("aria-label") || el.textContent || "").trim();
      // Required actions exist, are visible and are not cut off at the window edge.
      for (const label of required) {
        const els = [...document.querySelectorAll("button, [role=button], input, [role=searchbox]")].filter(
          (el) => name(el) === label || el.getAttribute("aria-label") === label || el.labels?.[0]?.textContent?.trim() === label,
        );
        const shown = els.filter(visible);
        if (!shown.length) problems.push(`missing or hidden: ${label}`);
        for (const el of shown) {
          const r = el.getBoundingClientRect();
          if (r.right > vw + 1 || r.left < -1) problems.push(`cut off at window edge: ${label}`);
        }
      }
      // Text clipped without an ellipsis inside controls and status labels.
      for (const el of document.querySelectorAll("button, .ui-badge, th, label")) {
        if (!visible(el)) continue;
        const s = getComputedStyle(el);
        if (el.scrollWidth > el.clientWidth + 2 && s.overflow !== "visible" && s.textOverflow !== "ellipsis" && !el.querySelector("[class*=ellipsis], .truncate")) {
          problems.push(`clipped text: <${el.tagName.toLowerCase()}> "${name(el).slice(0, 40)}"`);
        }
      }
      // Contrast is measured separately on rendered pixels (checks.cjs: contrastAudit).
      return { problems };
    },
    { required },
  );
}

/**
 * Real usability of the main movie list (#16): the part of the list's scroll area that is actually
 * on screen (window ∩ every clipping ancestor), the column header, and how many rows/cards are
 * fully inside it and not covered by anything else (hit-tested at their corners and centre).
 * Then it checks that the list really scrolls when it has more content.
 */
async function listUsability(page) {
  return page.evaluate(async () => {
    const main = [...document.querySelectorAll(".library-scroll, .ui-table-wrap")].find((e) => !e.closest(".inspector, .pane--inspector, .ms-dock") && e.getBoundingClientRect().width > 0);
    if (!main) return { found: false };
    const clipRect = (el) => {
      let r = el.getBoundingClientRect();
      let box = { top: Math.max(r.top, 0), left: Math.max(r.left, 0), bottom: Math.min(r.bottom, innerHeight), right: Math.min(r.right, innerWidth) };
      for (let a = el.parentElement; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.overflowX === "visible" && s.overflowY === "visible" && s.clipPath === "none") continue;
        const q = a.getBoundingClientRect();
        box = { top: Math.max(box.top, q.top), left: Math.max(box.left, q.left), bottom: Math.min(box.bottom, q.bottom), right: Math.min(box.right, q.right) };
      }
      return box;
    };
    // The scroll container's own content box, cut by everything around it.
    const outer = clipRect(main);
    const ms = getComputedStyle(main);
    const inner = {
      top: Math.max(outer.top, main.getBoundingClientRect().top + main.clientTop),
      left: outer.left,
      bottom: Math.min(outer.bottom, main.getBoundingClientRect().top + main.clientTop + main.clientHeight),
      right: Math.min(outer.right, main.getBoundingClientRect().left + main.clientLeft + main.clientWidth),
    };
    const height = Math.max(0, inner.bottom - inner.top);
    const width = Math.max(0, inner.right - inner.left);
    const reachable = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      if (r.top < inner.top - 1 || r.bottom > inner.bottom + 1) return false;
      // Inside rounded corners: a quarter in from each edge, and the centre.
      const right = Math.min(r.right, inner.right);
      const xs = [r.left + (right - r.left) * 0.25, r.left + (right - r.left) * 0.5, r.left + (right - r.left) * 0.75];
      const pts = [[xs[0], r.top + r.height * 0.25], [xs[1], r.top + r.height / 2], [xs[2], r.top + r.height * 0.75]];
      return pts.every(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return hit && (hit === el || el.contains(hit));
      });
    };
    // The header cells (sticky inside the scroll area), not the <thead> box that scrolls away.
    const head = main.querySelector("thead th");
    let headerVisible = null;
    if (head) {
      const r = head.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
      headerVisible = r.height > 0 && r.top >= inner.top - 1 && r.bottom <= inner.bottom + 1 && !!hit && head.contains(hit);
    }
    const items = [...main.querySelectorAll("tbody tr, .movie-card")];
    const full = items.filter(reachable).length;
    let scrolls = null;
    if (main.scrollHeight > main.clientHeight + 2) {
      const before = main.scrollTop;
      // Scroll towards whichever side has room (the list may already be at its end).
      const atEnd = before + main.clientHeight >= main.scrollHeight - 1;
      main.scrollTop = before + (atEnd ? -40 : 40);
      await new Promise((r) => requestAnimationFrame(() => r()));
      scrolls = main.scrollTop !== before;
      main.scrollTop = before;
    }
    return { found: true, height: Math.round(height), width: Math.round(width), clientHeight: main.clientHeight, headerVisible, items: items.length, full, scrolls, overflowY: ms.overflowY };
  });
}

/** Problems for a list that is not really usable: < 2 whole rows/cards, hidden header, no scroll. */
function listProblems(u, { minItems = 2 } = {}) {
  if (!u.found) return ["movie list not found"];
  const p = [];
  if (u.items > 0 && u.full < Math.min(minItems, u.items)) p.push(`only ${u.full} whole row(s)/card(s) usable in the list (area ${u.width}×${u.height}px)`);
  if (u.headerVisible === false) p.push("list column header hidden");
  if (u.scrolls === false) p.push("list has more content but does not scroll");
  return p;
}

async function focusRingVisible(page) {
  // Tab into the page and confirm the focused element draws a ring.
  const misses = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return { ok: true };
      const ring = (e) => {
        const s = getComputedStyle(e);
        return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      };
      return { ok: ring(el) || [...el.children].some(ring), what: `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30)}"` };
    });
    if (!r.ok) misses.push(`no visible focus ring on ${r.what}`);
  }
  // Then one of each kind of focusable thing the themes restyle.
  const kinds = await page.evaluate(() => {
    const out = [];
    for (const sel of [".ui-button--primary", ".ui-button", ".ui-icon-button", '[role="option"]', "tbody tr[tabindex]", ".ui-input", '[role="radio"]']) {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > 0);
      if (!el) continue;
      el.focus();
      const s = (e) => getComputedStyle(e);
      const ring = (e) => (s(e).outlineStyle !== "none" && parseFloat(s(e).outlineWidth) > 0) || s(e).boxShadow !== "none";
      const clipped = s(el).clipPath !== "none";
      if (document.activeElement === el && (!(ring(el) || [...el.children].some(ring)) || clipped)) out.push(`no visible focus ring on ${sel}${clipped ? " (clipped)" : ""}`);
    }
    return out;
  });
  return [...misses, ...kinds];
}

const shot = async (page, rel) => {
  if (!SHOTS) return;
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, type: "jpeg", quality: 60 });
};

const LIB_ACTIONS = ["Добавить папку", "Обновить", "Открыть", "Показать в папке", "Сохранить"];
const DL_ACTIONS = ["Скачать", "Открыть .torrent", "Пауза", "Продолжить", "Повторить", "Убрать из списка"];

async function libraryWithInspector(page, layout) {
  if (layout === "showcase") await page.getByRole("button", { name: "Весь каталог" }).click();
  await page.getByText("Город под дождём").first().click();
  await page.getByRole("complementary", { name: "Фильм" }).waitFor();
  await page.waitForTimeout(250);
}

async function downloadsWithSettings(page) {
  await navTo(page, "Загрузки");
  await page.getByRole("heading", { name: "Загрузки", level: 1 }).waitFor();
  await page.getByRole("button", { name: "Настройки загрузок" }).click();
  await page.getByLabel("Одновременно").waitFor();
  await page.waitForTimeout(250);
}

const SETTINGS_ACTIONS = ["Одновременно", "Соединений на файл", "Выбрать"];

/** One screen: real reachability of the actions, generic defects, and (desktop) measured contrast. */
async function screen(page, name, actions, { contrast, list }) {
  const out = { problems: [] };
  const reach = await reachability(page, actions);
  out.reach = reach.actions;
  out.problems.push(...reach.problems.map((p) => `${name}: ${p}`));
  const generic = await inspect(page, []);
  out.problems.push(...generic.problems.map((p) => `${name}: ${p}`));
  if (list) {
    out.list = await listUsability(page);
    out.problems.push(...listProblems(out.list).map((p) => `${name}: ${p}`));
  }
  if (contrast) {
    const a = await contrastAudit(page);
    const st = await stateAudit(page);
    out.contrast = { base: a.summary, states: st.summary };
    out.contrastItems = [...a.items, ...st.items].filter((i) => i.method !== "measured" || !i.pass).map(({ box, fillBox, trackBox, color, opacity, ...rest }) => rest);
    out.problems.push(...[...contrastFailures(a), ...contrastFailures(st)].map((p) => `${name}: ${p}`));
  }
  return out;
}

async function matrix(browser, size, density, withShots) {
  const contrast = size === "desktop";
  for (const layout of LAYOUTS) {
    for (const theme of THEMES) {
      const tag = `${layout} × ${theme} @${size}/${density}`;
      const { page, errors } = await open(browser, { layout, theme, density, size });
      const problems = [];
      const screens = {};
      try {
        if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== theme) problems.push("theme not applied");
        if ((await page.evaluate(() => document.documentElement.dataset.backend)) !== "mock") problems.push("demo bundle is not marked as mock");
        if (layout === "showcase") {
          await page.getByRole("heading", { name: "Недавно добавленные" }).waitFor();
          screens.dashboard = await screen(page, "dashboard", ["Весь каталог"], { contrast });
          if (withShots) await shot(page, `${layout}/${theme}-dashboard.jpg`);
        }
        await libraryWithInspector(page, layout);
        screens.library = await screen(page, "library", LIB_ACTIONS, { contrast, list: true });
        if (withShots) await shot(page, `${layout}/${theme}-library.jpg`);
        if (size === "desktop") problems.push(...(await focusRingVisible(page)).map((p) => `library: ${p}`));
        await downloadsWithSettings(page);
        screens.downloads = await screen(page, "downloads", [...DL_ACTIONS, ...SETTINGS_ACTIONS], { contrast });
        if (withShots) await shot(page, `${layout}/${theme}-downloads.jpg`);
        for (const sc of Object.values(screens)) problems.push(...sc.problems);
        for (const sc of Object.values(screens)) delete sc.problems;
        record(tag, [...problems, ...errors], { layout, theme, size, density, screens });
      } catch (e) {
        record(tag, [...problems, ...errors, `step failed: ${e.message.split("\n")[0]}`], { layout, theme, size, density, screens });
      }
      await page.close();
    }
  }
}

async function extras(browser) {
  // Sizes and density, one representative theme per layout, with screenshots.
  const pairs = { "media-station": "arctic", cinema: "midnight-cinema", archive: "noir", showcase: "cyberpunk" };
  for (const [layout, theme] of Object.entries(pairs)) {
    for (const [size, density] of [["min", "compact"], ["wide", "standard"]]) {
      const { page } = await open(browser, { layout, theme, density, size });
      await libraryWithInspector(page, layout);
      await shot(page, `sizes/${layout}-${size}-${density}-library.jpg`);
      await downloadsWithSettings(page);
      await shot(page, `sizes/${layout}-${size}-${density}-downloads.jpg`);
      await page.close();
    }
    for (const fixture of ["empty", "large"]) {
      const { page, errors } = await open(browser, { layout, theme, query: `?frozen&fixture=${fixture}` });
      const problems = [];
      if (fixture === "empty") {
        if (layout === "showcase" && !(await page.getByRole("button", { name: "Весь каталог" }).count())) {
          /* dashboard may lead straight to the empty state */
        }
        if (!(await page.getByRole("button", { name: "Добавить папку" }).first().isVisible())) problems.push("empty library offers no way to add a folder");
      } else {
        if (layout === "showcase") await page.getByRole("button", { name: "Весь каталог" }).click();
        await page.waitForTimeout(300);
      }
      problems.push(...(await inspect(page, ["Добавить папку"])).problems);
      await shot(page, `fixtures/${layout}-${fixture}-library.jpg`);
      await navTo(page, "Загрузки");
      await page.waitForTimeout(300);
      problems.push(...(await inspect(page, ["Скачать"])).problems);
      await shot(page, `fixtures/${layout}-${fixture}-downloads.jpg`);
      record(`fixture ${fixture} in ${layout}`, [...problems, ...errors]);
      await page.close();
    }
  }
}

async function setView(page, view) {
  const radio = page.getByRole("radiogroup", { name: "Вид библиотеки" }).getByRole("radio", { name: view === "grid" ? "Карточки" : "Таблица" });
  if (await radio.count()) await radio.click();
  await page.waitForTimeout(200);
}

// #16: Media Station at the minimum window with the inspector, filters and the dock open.
async function mediaStationMinimum(browser) {
  for (const theme of THEMES) {
    for (const density of ["compact", "standard"]) {
      for (const view of ["table", "grid"]) {
        const tag = `#16 media-station min ${theme}/${density}/${view}: list usable with inspector + dock`;
        const { page, errors } = await open(browser, { layout: "media-station", theme, density, size: "min" });
        try {
          await setView(page, view);
          await libraryWithInspector(page, "media-station");
          const dockOpen = await page.getByRole("button", { name: "Свернуть панель загрузок" }).isVisible();
          const u = await listUsability(page);
          const lib = await inspect(page, LIB_ACTIONS);
          const problems = [...(dockOpen ? [] : ["dock is not expanded"]), ...listProblems(u), ...lib.problems];
          if (theme === "arctic" || theme === "noir") await shot(page, `sizes/media-station-min-${density}-${view}-${theme}.jpg`);
          record(tag, [...problems, ...errors], { list: u });
        } catch (e) {
          record(tag, [...errors, `step failed: ${e.message.split("\n")[0]}`]);
        }
        await page.close();
      }
    }
  }
  // Large and empty catalogue, keyboard, dock toggling and restoring sizes on a bigger window.
  {
    const { page, errors } = await open(browser, { layout: "media-station", density: "standard", size: "min", query: "?frozen&fixture=large" });
    await libraryWithInspector(page, "media-station");
    const u = await listUsability(page);
    const problems = listProblems(u);
    // Keyboard: arrows move the selection and keep it in view.
    await page.locator("tbody tr[aria-selected=true]").first().focus();
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(150);
    const sel = await page.evaluate(() => {
      const row = document.querySelector("tbody tr[aria-selected=true]");
      const wrap = row?.closest(".ui-table-wrap, .library-scroll");
      if (!row || !wrap) return null;
      const r = row.getBoundingClientRect(), w = wrap.getBoundingClientRect();
      return { inView: r.top >= w.top - 1 && r.bottom <= w.bottom + 1, focused: document.activeElement === row };
    });
    if (!sel || !sel.inView) problems.push(`keyboard selection left the visible list: ${JSON.stringify(sel)}`);
    record("#16 media-station min, 600 movies: list usable, keyboard keeps selection in view", [...problems, ...errors], { list: u });
    // Collapse → more room; expand → same as before; the stored height is untouched.
    const h0 = u.height;
    await page.getByRole("button", { name: "Свернуть панель загрузок" }).click();
    await page.waitForTimeout(150);
    const collapsed = await listUsability(page);
    await page.getByRole("button", { name: "Развернуть панель загрузок" }).click();
    await page.waitForTimeout(150);
    const expanded = await listUsability(page);
    const p2 = [];
    if (!(collapsed.height > h0)) p2.push(`collapsing the dock did not give the list more room (${h0} → ${collapsed.height})`);
    if (Math.abs(expanded.height - h0) > 1) p2.push(`expanding again changed the list area (${h0} → ${expanded.height})`);
    // A bigger window restores the stored dock height (190 px by default).
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(250);
    const dockH = await page.evaluate(() => Math.round(document.querySelector(".ms-dock").getBoundingClientRect().height));
    if (Math.abs(dockH - 190) > 2) p2.push(`dock height on 1280×800 is ${dockH}px, stored 190px`);
    const big = await listUsability(page);
    p2.push(...listProblems(big, { minItems: 8 }));
    await page.setViewportSize({ width: 800, height: 500 });
    await page.waitForTimeout(250);
    const back = await listUsability(page);
    if (Math.abs(back.height - h0) > 1) p2.push(`back at 800×500 the list area is ${back.height}px, was ${h0}px`);
    record("#16 media-station: dock collapse/expand and window resize keep sizes", p2);
    await page.close();
  }
  {
    const { page, errors } = await open(browser, { layout: "media-station", density: "compact", size: "min", query: "?frozen&fixture=empty" });
    const ok = await page.getByRole("button", { name: "Добавить папку" }).first().isVisible();
    record("#16 media-station min, empty library: add-folder reachable", [...(ok ? [] : ["no visible add-folder action"]), ...(await inspect(page, ["Добавить папку"])).problems, ...errors]);
    await page.close();
  }
}

async function behaviour(browser) {
  // Production demo bundle is marked as mock, and its assets are hashed build files.
  {
    const { page } = await open(browser, { query: "" });
    const info = await page.evaluate(() => ({
      backend: document.documentElement.dataset.backend,
      title: document.title,
      scripts: [...document.querySelectorAll("script[src]")].map((s) => s.getAttribute("src")),
    }));
    const prod = info.scripts.some((s) => /\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.js$/.test(s));
    record(`bundle is ${DEV ? "the dev server" : "the production build"} and marked as mock`, [
      ...(info.backend === "mock" && /мок/.test(info.title) ? [] : [`marker: ${JSON.stringify(info)}`]),
      ...(DEV || prod ? [] : [`not a production bundle: ${info.scripts.join(", ")}`]),
    ]);
    await page.close();
  }
  // Drafts survive layout and theme switches in the real bundle (#14 scenario, without a save).
  {
    const { page, errors } = await open(browser, { query: "?frozen" });
    await libraryWithInspector(page, "media-station");
    await page.getByLabel("Название").fill("Черновик B");
    await navTo(page, "Загрузки");
    await page.getByLabel("Ссылка на файл или magnet").fill("https://example.org/draft.mkv");
    await navTo(page, "Настройки");
    await page.getByLabel("Одновременно").fill("9");
    await page.getByRole("radiogroup", { name: "Компоновка" }).getByRole("radio", { name: /^Archive/ }).click();
    await page.getByRole("radiogroup", { name: "Тема" }).getByRole("radio", { name: /^RPG/ }).click();
    await page.waitForSelector('html[data-theme="rpg"]');
    await page.getByRole("radiogroup", { name: "Компоновка" }).getByRole("radio", { name: /^Cinema/ }).click();
    const settings = await page.getByLabel("Одновременно").inputValue();
    await navTo(page, "Загрузки");
    const link = await page.getByLabel("Ссылка на файл или magnet").first().inputValue();
    await navTo(page, "Библиотека");
    const title = await page.getByLabel("Название").inputValue();
    const problems = [];
    if (title !== "Черновик B") problems.push(`movie draft: ${title}`);
    if (link !== "https://example.org/draft.mkv") problems.push(`link: ${link}`);
    if (settings !== "9") problems.push(`settings draft: ${settings}`);
    record("drafts survive layout/theme switches (browser)", [...problems, ...errors]);
    await page.close();
  }
  // Lazy themes: only the chosen theme's module is fetched; another loads when picked.
  // Dev server: /themes/<id>/… URLs. Production bundle: lazy chunks named assets/theme-<hash>.
  {
    const { page } = await open(browser, { theme: "arctic", query: "" });
    const seen = [];
    page.on("request", (r) => seen.push(r.url()));
    const initial = await page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name));
    const isThemeChunk = (u) => (DEV ? /\/themes\/(?!fx\/)[a-z-]+\/(?!index\.ts)/.test(u) : /\/assets\/theme-[^/]+\.(js|css)$/.test(u));
    const atStart = initial.filter(isThemeChunk);
    const others = DEV ? atStart.filter((u) => !u.includes("/themes/arctic/")) : atStart.filter((u) => u.endsWith(".js")).slice(1);
    await navTo(page, "Настройки");
    await page.getByRole("radiogroup", { name: "Тема" }).getByRole("radio", { name: /^Synthwave/ }).click();
    await page.waitForSelector('html[data-theme="synthwave"]');
    const fetched = seen.some((u) => (DEV ? u.includes("/themes/synthwave/") : isThemeChunk(u)));
    record("themes load lazily", [
      ...(others.length ? [`other themes fetched at start: ${others.join(", ")}`] : []),
      ...(fetched ? [] : ["picking Synthwave fetched nothing"]),
    ]);
    // Persistence across a restart.
    await page.reload();
    await page.waitForSelector("html[data-theme]");
    const after = await page.evaluate(() => document.documentElement.dataset.theme);
    record("appearance survives a restart", after === "synthwave" ? [] : [`after reload: ${after}`]);
    await page.close();
  }
  // Fallbacks.
  {
    const { page } = await open(browser, { theme: "indigo-glass", layout: "nope" });
    const d = await page.evaluate(() => ({ ...document.documentElement.dataset }));
    record("unknown theme and layout fall back", d.theme === "arctic" && d.layout === "media-station" ? [] : [JSON.stringify(d)]);
    await page.close();
  }
  {
    const init = `for (const k of ["getItem","setItem"]) Storage.prototype[k] = () => { throw new Error("disabled"); };`;
    const { page, errors } = await open(browser, { init });
    const ok = await page.getByText("Город под дождём").first().isVisible();
    record("starts without local storage", [...(ok ? [] : ["library not shown"]), ...errors.filter((e) => !/disabled/.test(e))]);
    await page.close();
  }
  {
    const { page, errors } = await open(browser, { theme: "noir" });
    // Every theme chunk requested from now on fails (Noir's is loaded already).
    await page.route(DEV ? "**/themes/cyberpunk/**" : "**/assets/theme-*", (r) => r.abort());
    await navTo(page, "Настройки");
    await page.getByRole("radiogroup", { name: "Тема" }).getByRole("radio", { name: /^Cyberpunk/ }).click();
    await page.waitForTimeout(1500);
    const d = await page.evaluate(() => document.documentElement.dataset.theme);
    const msg = await page.getByRole("alert").count();
    record("a theme that fails to load falls back to Arctic with a message", d === "arctic" && msg > 0 ? [] : [`theme ${d}, alerts ${msg}`], {
      note: errors.length ? "expected console errors for the aborted request" : undefined,
    });
    await page.close();
  }
  // Motion contract.
  for (const [label, opts, expectAmbient] of [
    ["ambient runs with animations on", { theme: "synthwave" }, true],
    ["animations off: no ambient", { theme: "synthwave", animations: false }, false],
    ["reduced motion wins over animations on", { theme: "synthwave", reducedMotion: "reduce" }, false],
  ]) {
    const { page } = await open(browser, opts);
    const n = await page.getByTestId("ambient").count();
    const motion = await page.evaluate(() => document.documentElement.dataset.motion);
    record(label, (n > 0) === expectAmbient ? [] : [`ambient ${n}, data-motion ${motion}`]);
    await page.close();
  }
  {
    // A running download completes in the live (not frozen) mock: one effect, and no audio.
    const { page } = await open(browser, { theme: "midnight-cinema", query: "" });
    const audio = await page.evaluate(() => document.querySelectorAll("audio, video").length);
    const startEffects = await page.getByTestId("completion").count();
    record("no completion effect at start, no audio elements", startEffects === 0 && audio === 0 ? [] : [`effects ${startEffects}, audio ${audio}`]);
    await page.close();
  }
}

let browserVersion = null;

function contrastTotals(filter = () => true) {
  const t = { measured: 0, pass: 0, fail: 0, manual: 0, skip: 0 };
  for (const r of results.filter(filter)) {
    for (const sc of Object.values(r.screens || {})) {
      for (const part of Object.values(sc.contrast || {})) for (const k of Object.keys(t)) t[k] += part[k];
    }
  }
  return t;
}

function totals() {
  const matrix = results.filter((r) => r.layout);
  return {
    checks: results.length,
    passed: results.filter((r) => r.ok).length,
    combinations: new Set(matrix.map((r) => `${r.layout}/${r.theme}`)).size,
    matrixRuns: matrix.length,
    matrixPassed: matrix.filter((r) => r.ok).length,
    contrast: contrastTotals((r) => !!r.layout),
  };
}

function summaryMarkdown(meta) {
  const t = totals();
  const lines = [
    "# Browser matrix — summary",
    "",
    `Generated by \`npm run e2e\` (app/e2e/smoke.cjs). Level: ${meta.level}. Bundle: ${meta.bundle}.`,
    `Commit: \`${meta.commit}\`, Chromium ${meta.chromium}, ${meta.date}.`,
    "",
    `Checks: **${t.passed}/${t.checks}** passed. Matrix: ${t.combinations} combinations, ${t.matrixPassed}/${t.matrixRuns} runs passed`,
    "(4 layouts × 10 themes × 1280×800/standard, 800×500/compact, 800×500/standard, 1920×1080/standard).",
    "",
    `Contrast (measured on rendered pixels, 1280×800, library + downloads [+ dashboard], base + hover/focus states):`,
    `measured **${t.contrast.measured}** (pass ${t.contrast.pass}, fail ${t.contrast.fail}), manual ${t.contrast.manual}, skipped ${t.contrast.skip}.`,
    "Manual = text painted by a gradient/clip or indeterminate progress (see integration-report.md); skipped = disabled controls.",
    "",
    "| Layout × theme | 1280×800 | 800×500 compact | 800×500 standard | 1920×1080 | Contrast measured pass/fail · manual · skip | Min ratio |",
    "|---|---|---|---|---|---|---|",
  ];
  for (const layout of LAYOUTS) {
    for (const theme of THEMES) {
      const rs = results.filter((r) => r.layout === layout && r.theme === theme);
      const cell = (size, density) => {
        const r = rs.find((x) => x.size === size && x.density === density);
        return !r ? "—" : r.ok ? "✓" : "✗";
      };
      const c = contrastTotals((r) => r.layout === layout && r.theme === theme);
      let min = null;
      for (const r of rs) for (const sc of Object.values(r.screens || {})) for (const part of Object.values(sc.contrast || {})) if (part.min !== null && (min === null || part.min < min)) min = part.min;
      lines.push(`| ${layout} × ${theme} | ${cell("desktop", "standard")} | ${cell("min", "compact")} | ${cell("min", "standard")} | ${cell("wide", "standard")} | ${c.pass}/${c.fail} · ${c.manual} · ${c.skip} | ${min ?? "—"} |`);
    }
  }
  const other = results.filter((r) => !r.layout);
  lines.push("", "## Other checks", "", ...other.map((r) => `- ${r.ok ? "✓" : "✗"} ${r.name}${r.ok ? "" : ` — ${r.problems.join("; ")}`}`), "");
  return lines.join("\n");
}

(async () => {
  const vite = await startServer();
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  browserVersion = browser.version();
  try {
    if (want("matrix-desktop")) await matrix(browser, "desktop", "standard", SHOTS);
    if (want("matrix-min")) await matrix(browser, "min", "compact", false);
    if (want("matrix-min")) await matrix(browser, "min", "standard", false);
    if (want("matrix-wide")) await matrix(browser, "wide", "standard", false);
    if (want("extras")) await extras(browser);
    if (want("ms-min")) await mediaStationMinimum(browser);
    if (want("behaviour")) await behaviour(browser);
  } finally {
    await browser.close();
    vite.kill();
  }
  fs.mkdirSync(OUT, { recursive: true });
  if (!ONLY.length && !PARTIAL) {
    const meta = {
      level: "Chromium (Playwright) + MOCK backend; not the Rust backend",
      bundle: DEV ? "Vite dev server (--server=dev)" : "production bundle: vite build --mode demo (dist-demo) served by vite preview, html[data-backend=mock]",
      commit: (() => {
        try {
          return require("node:child_process").execSync("git rev-parse --short HEAD", { cwd: APP }).toString().trim();
        } catch {
          return null;
        }
      })(),
      chromium: browserVersion,
      date: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ ...meta, totals: totals(), results }, null, 2) + "\n");
    fs.writeFileSync(path.join(OUT, "summary.md"), summaryMarkdown(meta));
  }
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
