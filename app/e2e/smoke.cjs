// Browser smoke over the integration matrix (#9).
//
// Level of verification: the real UI bundle in Chromium against the in-memory demo backend
// (src/demo/mockBackend.ts). It checks rendering, layout defects, accessibility basics and
// front-end behaviour; it does NOT exercise the Rust backend, the file system or the network.
//
// Usage (from app/):  npm run e2e            # all checks + screenshots into docs/ui/matrix/
//                     npm run e2e -- --no-shots
// Needs Chromium for Playwright once: npx playwright install chromium
// (or set PW_CHROMIUM to a Chromium executable).
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const APP = path.join(__dirname, "..");
const OUT = path.join(APP, "..", "docs", "ui", "matrix");
const PORT = 1431;
const BASE = `http://localhost:${PORT}`;
const SHOTS = !process.argv.includes("--no-shots");
// --only=group[,group]: run some groups (matrix-desktop, matrix-min, matrix-wide, extras, ms-min, behaviour).
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const want = (g) => !ONLY.length || ONLY.includes(g);

const LAYOUTS = ["media-station", "cinema", "archive", "showcase"];
const THEMES = ["arctic", "midnight-cinema", "noir", "cyberpunk", "synthwave", "retro-vhs", "rpg", "ronin", "corsair", "solarpunk"];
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
  const vite = spawn(process.execPath, [path.join(APP, "node_modules", "vite", "bin", "vite.js"), "--mode", "demo", "--port", String(PORT), "--strictPort"], {
    cwd: APP,
    stdio: ["ignore", "pipe", "pipe"],
  });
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
    ({ required, STATES }) => {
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
      // Contrast of status words over their real background.
      const rgba = (c) => (c.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => {
        const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const bgOf = (el) => {
        const layers = [];
        for (let e = el; e; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.backgroundImage !== "none") return null; // gradient/texture: measured by eye
          const c = rgba(s.backgroundColor);
          if ((c[3] ?? 1) > 0) {
            layers.push(c);
            if ((c[3] ?? 1) >= 1) break;
          }
        }
        let out = [255, 255, 255];
        for (const c of layers.reverse()) {
          const a = c[3] ?? 1;
          out = out.map((v, i) => v * (1 - a) + c[i] * a);
        }
        return out;
      };
      const contrasts = [];
      for (const label of STATES) {
        const els = [...document.querySelectorAll("body *")].filter((e) => e.childElementCount === 0 && e.textContent.trim() === label && visible(e));
        for (const el of els.slice(0, 1)) {
          const bg = bgOf(el);
          if (!bg) continue;
          const fg = rgba(getComputedStyle(el).color);
          const a = fg[3] ?? 1;
          const mixed = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
          const [x, y] = [lum(mixed), lum(bg)].sort((p, q) => q - p);
          const ratio = (x + 0.05) / (y + 0.05);
          contrasts.push(ratio);
          if (ratio < 4.5) problems.push(`status "${label}" contrast ${ratio.toFixed(2)} < 4.5`);
        }
      }
      return { problems, minContrast: contrasts.length ? Math.min(...contrasts) : null };
    },
    { required, STATES },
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
      main.scrollTop = before + 40;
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

async function matrix(browser, size, density, withShots) {
  for (const layout of LAYOUTS) {
    for (const theme of THEMES) {
      const tag = `${layout} × ${theme} @${size}/${density}`;
      const { page, errors } = await open(browser, { layout, theme, density, size });
      const problems = [];
      try {
        if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== theme) problems.push("theme not applied");
        if (layout === "showcase") {
          await page.getByRole("heading", { name: "Недавно добавленные" }).waitFor();
          problems.push(...(await inspect(page, ["Весь каталог"])).problems);
          if (withShots) await shot(page, `${layout}/${theme}-dashboard.jpg`);
        }
        await libraryWithInspector(page, layout);
        const lib = await inspect(page, LIB_ACTIONS);
        problems.push(...lib.problems.map((p) => `library: ${p}`));
        if (withShots) await shot(page, `${layout}/${theme}-library.jpg`);
        if (size === "desktop") problems.push(...(await focusRingVisible(page)).map((p) => `library: ${p}`));
        await downloadsWithSettings(page);
        const dl = await inspect(page, DL_ACTIONS);
        problems.push(...dl.problems.map((p) => `downloads: ${p}`));
        if (withShots) await shot(page, `${layout}/${theme}-downloads.jpg`);
        record(tag, [...problems, ...errors], { minStatusContrast: dl.minContrast && Number(dl.minContrast.toFixed(2)) });
      } catch (e) {
        record(tag, [...problems, ...errors, `step failed: ${e.message.split("\n")[0]}`]);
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
  // Lazy themes: only the chosen theme's module is fetched; another loads when picked.
  {
    const { page } = await open(browser, { theme: "arctic", query: "" });
    const seen = [];
    page.on("request", (r) => seen.push(r.url()));
    const initial = await page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name));
    const others = initial.filter((u) => /\/themes\/(?!arctic\/|fx\/)[a-z-]+\/(?!index\.ts)/.test(u));
    await navTo(page, "Настройки");
    await page.getByRole("radiogroup", { name: "Тема" }).getByRole("radio", { name: /^Synthwave/ }).click();
    await page.waitForSelector('html[data-theme="synthwave"]');
    const fetched = seen.some((u) => u.includes("/themes/synthwave/"));
    record("themes load lazily", [
      ...(others.length ? [`fetched at start: ${others.join(", ")}`] : []),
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
    await page.route("**/themes/cyberpunk/**", (r) => r.abort());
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

(async () => {
  const vite = await startServer();
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  try {
    if (want("matrix-desktop")) await matrix(browser, "desktop", "standard", SHOTS);
    if (want("matrix-min")) await matrix(browser, "min", "compact", false);
    if (want("matrix-wide")) await matrix(browser, "wide", "standard", false);
    if (want("extras")) await extras(browser);
    if (want("ms-min")) await mediaStationMinimum(browser);
    if (want("behaviour")) await behaviour(browser);
  } finally {
    await browser.close();
    vite.kill();
  }
  fs.mkdirSync(OUT, { recursive: true });
  if (!ONLY.length) fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ level: "Chromium + mock backend", results }, null, 2) + "\n");
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
