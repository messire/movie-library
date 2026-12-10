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
    await matrix(browser, "desktop", "standard", SHOTS);
    await matrix(browser, "min", "compact", false);
    await matrix(browser, "wide", "standard", false);
    await extras(browser);
    await behaviour(browser);
  } finally {
    await browser.close();
    vite.kill();
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ level: "Chromium + mock backend", results }, null, 2) + "\n");
  console.log(`\n${results.length - failures}/${results.length} passed`);
  process.exit(failures ? 1 : 0);
})();
