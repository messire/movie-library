// Measurements for the browser matrix (#17): real reachability of actions and contrast measured on
// the pixels actually rendered behind the text (gradients, textures and overlays included).

/**
 * Required actions must be really usable, not just present in the DOM: for each label, one
 * matching control that is (after scrolling it into view inside its own scroll containers, like a
 * user would) inside the window and every clipping ancestor, not covered by anything else
 * (hit-test), and focusable from the keyboard. Scroll positions are restored afterwards.
 * Result per label: "visible" (on screen as is), "scrolled" (reachable by scrolling) or a problem.
 */
async function reachability(page, labels) {
  return page.evaluate(async (labels) => {
    const out = { problems: [], actions: {} };
    const nameOf = (el) => (el.getAttribute("aria-label") || el.labels?.[0]?.textContent || el.textContent || "").trim();
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.closest("[aria-hidden=true], [inert]");
    };
    const clipBox = (el) => {
      const r = el.getBoundingClientRect();
      let b = { top: Math.max(0, r.top), left: Math.max(0, r.left), bottom: Math.min(innerHeight, r.bottom), right: Math.min(innerWidth, r.right) };
      for (let a = el.parentElement; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.overflowX === "visible" && s.overflowY === "visible") continue;
        const q = a.getBoundingClientRect();
        b = { top: Math.max(b.top, q.top), left: Math.max(b.left, q.left), bottom: Math.min(b.bottom, q.bottom), right: Math.min(b.right, q.right) };
      }
      return b;
    };
    const usable = (el) => {
      const r = el.getBoundingClientRect();
      const b = clipBox(el);
      const w = b.right - b.left, h = b.bottom - b.top;
      // At least 2/3 of the control is visible in both directions, and its visible centre hits it.
      if (w < Math.min(r.width, 24) * 0.66 || h < r.height * 0.66) return "clipped";
      const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === el || el.contains(hit) || hit.contains(el) || (el.labels && [...el.labels].some((l) => l.contains(hit))))) {
        return `covered by <${hit?.tagName.toLowerCase()} class="${hit?.className?.baseVal ?? hit?.className ?? ""}">`;
      }
      return null;
    };
    const scrollers = [];
    const saveScroll = (el) => {
      for (let a = el.parentElement; a; a = a.parentElement) if (a.scrollHeight > a.clientHeight || a.scrollWidth > a.clientWidth) scrollers.push([a, a.scrollTop, a.scrollLeft]);
    };
    for (const label of labels) {
      const cands = [...document.querySelectorAll("button, [role=button], a[href], input, select, textarea, [role=searchbox], [role=radio], [role=tab], [role=option]")].filter(
        (el) => nameOf(el) === label || el.getAttribute("aria-label") === label,
      );
      const vis = cands.filter(shown);
      if (!vis.length) {
        out.problems.push(`missing or hidden: ${label}`);
        out.actions[label] = "missing";
        continue;
      }
      let best = null;
      for (const el of vis) {
        const why = usable(el);
        if (!why) {
          best = { el, how: "visible" };
          break;
        }
      }
      if (!best) {
        for (const el of vis) {
          saveScroll(el);
          el.scrollIntoView({ block: "nearest", inline: "nearest" });
          await new Promise((r) => requestAnimationFrame(() => r()));
          if (!usable(el)) {
            best = { el, how: "scrolled" };
            break;
          }
        }
      }
      if (!best) {
        const why = usable(vis[0]);
        out.problems.push(`not reachable: ${label} (${why})`);
        out.actions[label] = `unreachable: ${why}`;
        continue;
      }
      const el = best.el;
      const focusable = el.tabIndex >= 0 || el.matches("input, select, textarea, button, a[href]");
      if (!focusable) out.problems.push(`not focusable from the keyboard: ${label}`);
      out.actions[label] = best.how + (el.disabled ? " (disabled now)" : "");
    }
    for (const [a, t, l] of scrollers.reverse()) {
      a.scrollTop = t;
      a.scrollLeft = l;
    }
    return out;
  }, labels);
}

/**
 * Contrast of visible text against the pixels actually behind it.
 * 1. Mark every visible text-bearing element in scope (leaf text runs) and record its colour, size
 *    and weight; elements whose text is painted by a gradient/clip (background-clip: text) are
 *    "manual" (no single text colour to measure).
 * 2. Make only the text transparent (layout unchanged), pause animations, take one screenshot.
 * 3. For each element, read the background pixels under its text box and compute the WCAG ratio
 *    of its text colour (alpha-blended over each pixel) against each pixel. The measured value is
 *    the 10th percentile (the worst 10 % of pixels are treated as texture noise; the minimum is
 *    reported too). Required: 4.5:1, or 3:1 for large text (≥ 24 px, or ≥ 18.66 px and bold).
 * Disabled controls are not measured (WCAG exempts inactive components) and are counted as "skip".
 * Also measured, as non-text (3:1): the filled part of each progress bar against its track.
 */
/**
 * Interactive states: hover and keyboard focus on representative controls, measured like above
 * but only inside the element in that state.
 */
async function stateAudit(page) {
  const targets = [
    ["hover", ".ui-button--primary:not(:disabled)"],
    ["hover", ".ui-button:not(.ui-button--primary):not(:disabled)"],
    ["hover", "tbody tr[tabindex]:not([aria-selected=true]), .movie-card:not([aria-selected=true])"],
    ["focus", ".ui-button:not(:disabled)"],
    ["focus", "tbody tr[tabindex], .movie-card"],
    ["focus", "nav button"],
  ];
  const items = [];
  for (const [state, sel] of targets) {
    const loc = page.locator(sel).filter({ visible: true }).first();
    if (!(await loc.count())) continue;
    try {
      if (state === "hover") await loc.hover({ timeout: 1500 });
      else await loc.focus({ timeout: 1500 });
    } catch {
      continue;
    }
    await page.waitForTimeout(220);
    await loc.evaluate((el) => (el.dataset.ctScope = "1"));
    const a = await contrastAudit(page, "[data-ct-scope]");
    await loc.evaluate((el) => delete el.dataset.ctScope);
    for (const it of a.items) items.push({ ...it, state: `${state} ${sel.split(",")[0]}` });
    await page.mouse.move(1, 1);
  }
  return { items, summary: summarize(items) };
}

async function contrastAudit(page, scope = "body") {
  // Freeze animations and transitions first, so boxes measured now match the screenshot.
  await page.evaluate(() => {
    const st = document.createElement("style");
    st.id = "__ct-freeze";
    st.textContent = "*, *::before, *::after { animation-play-state: paused !important; transition: none !important; }";
    document.head.appendChild(st);
  });
  await page.waitForTimeout(50);
  const items = await page.evaluate((scope) => {
    const root = document.querySelector(scope) || document.body;
    const list = [];
    const seen = new Set();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim()) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (el.closest("[aria-hidden=true], .effect-layer, script, style, option, .sr-only, svg")) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.display === "none" || parseFloat(s.opacity) === 0) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
      if (!rects.length) continue;
      const r = rects[0];
      // Visually hidden text (1px clip) and text outside the window are skipped.
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
      let clipped = false;
      for (let a = el; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.clipPath !== "none" && a.getBoundingClientRect().width <= 2) clipped = true;
        if (cs.overflow !== "visible") {
          const q = a.getBoundingClientRect();
          if (r.bottom <= q.top || r.top >= q.bottom || r.right <= q.left || r.left >= q.right) clipped = true;
        }
      }
      if (clipped) continue;
      // Text under another element (an overlay drawer, a sticky header) is not what the user sees.
      const cx = r.left + Math.min(r.width, innerWidth - r.left) / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, cx)), Math.min(innerHeight - 1, Math.max(0, cy)));
      if (hit && !(hit === el || el.contains(hit) || hit.contains(el))) continue;
      // Effective opacity of the element and its ancestors scales the text colour.
      let opacity = 1;
      for (let a = el; a; a = a.parentElement) opacity *= parseFloat(getComputedStyle(a).opacity);
      const disabled = !!el.closest("button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled=true]");
      const clipText = s.webkitBackgroundClip === "text" || s.backgroundClip === "text" || s.webkitTextFillColor === "rgba(0, 0, 0, 0)";
      const size = parseFloat(s.fontSize);
      const bold = parseInt(s.fontWeight, 10) >= 700;
      const id = list.length;
      el.dataset.ctId = String(id);
      list.push({
        id,
        text: n.textContent.trim().slice(0, 40),
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || "").split(" ").filter(Boolean).slice(0, 2).join("."),
        color: s.color,
        opacity,
        box: { x: Math.max(0, r.left), y: Math.max(0, r.top), w: Math.min(innerWidth, r.right) - Math.max(0, r.left), h: Math.min(innerHeight, r.bottom) - Math.max(0, r.top) },
        large: size >= 24 || (size >= 18.66 && bold),
        method: disabled ? "skip" : clipText ? "manual" : "measured",
        note: disabled ? "disabled control" : clipText ? "text painted by gradient/clip" : undefined,
      });
    }
    // Progress bars: the fill against the track (non-text, 3:1).
    for (const bar of root.querySelectorAll(".ui-progress")) {
      const fill = bar.querySelector(".ui-progress__fill, [class*=fill], [class*=bar]");
      const br = bar.getBoundingClientRect();
      if (!fill || br.width < 10 || br.height < 2 || br.bottom <= 0 || br.top >= innerHeight) continue;
      const fr = fill.getBoundingClientRect();
      if (fr.width < 4 || fr.right > br.right - 4) continue; // need both fill and some track
      const id = list.length;
      list.push({
        id,
        text: "progress fill vs track",
        tag: "progress",
        cls: "",
        nonText: true,
        fillBox: { x: fr.left + 1, y: br.top + br.height / 2 - 0.5, w: Math.max(1, fr.width - 2), h: 1 },
        trackBox: { x: fr.right + 1, y: br.top + br.height / 2 - 0.5, w: Math.max(1, br.right - fr.right - 2), h: 1 },
        method: bar.getAttribute("data-indeterminate") != null || bar.classList.contains("ui-progress--indeterminate") ? "manual" : "measured",
        note: undefined,
      });
      if (list[id].method === "manual") list[id].note = "indeterminate (animated stripes)";
    }
    if (list.length) {
      const st = document.createElement("style");
      st.id = "__ct-style";
      st.textContent = `[data-ct-id], [data-ct-id] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }
        *, *::before, *::after { animation-play-state: paused !important; transition: none !important; }`;
      document.head.appendChild(st);
    }
    return list;
  }, scope);
  if (!items.length) {
    await page.evaluate(() => document.getElementById("__ct-freeze")?.remove());
    return { items: [], summary: summarize([]) };
  }
  await page.waitForTimeout(60);
  const png = await page.screenshot({ type: "png", animations: "disabled" });
  if (process.env.CT_DEBUG) require("node:fs").writeFileSync(process.env.CT_DEBUG, png);
  // Restore text, then read the pixels.
  await page.evaluate(() => {
    document.getElementById("__ct-style")?.remove();
    document.getElementById("__ct-freeze")?.remove();
    for (const el of document.querySelectorAll("[data-ct-id]")) delete el.dataset.ctId;
  });
  const results = await page.evaluate(
    async ({ b64, items }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const scale = img.naturalWidth / innerWidth;
      const px = (box) => {
        const x = Math.max(0, Math.floor(box.x * scale)), y = Math.max(0, Math.floor(box.y * scale));
        const w = Math.max(1, Math.min(c.width - x, Math.floor(box.w * scale))), h = Math.max(1, Math.min(c.height - y, Math.floor(box.h * scale)));
        const d = ctx.getImageData(x, y, w, h).data;
        const out = [];
        const step = Math.max(1, Math.floor((w * h) / 4000));
        for (let i = 0; i < w * h; i += step) out.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
        return out;
      };
      const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const ratio = (a, b) => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
      };
      const parse = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const median = (arr) => {
        const ch = [0, 1, 2].map((i) => arr.map((p) => p[i]).sort((a, b) => a - b)[Math.floor(arr.length / 2)]);
        return ch;
      };
      return items.map((it) => {
        if (it.method !== "measured") return { ...it };
        if (it.nonText) {
          const r = ratio(median(px(it.fillBox)), median(px(it.trackBox)));
          return { ...it, required: 3, ratio: +r.toFixed(2), min: +r.toFixed(2), pass: r >= 3 };
        }
        const [r0, g0, b0, a0 = 1] = parse(it.color);
        const a = a0 * it.opacity;
        const bg = px(it.box);
        const rs = bg.map((p) => ratio([r0 * a + p[0] * (1 - a), g0 * a + p[1] * (1 - a), b0 * a + p[2] * (1 - a)], p)).sort((x, y) => x - y);
        const p10 = rs[Math.floor(rs.length * 0.1)];
        const required = it.large ? 3 : 4.5;
        return { ...it, required, ratio: +p10.toFixed(2), min: +rs[0].toFixed(2), pass: p10 >= required };
      });
    },
    { b64: png.toString("base64"), items },
  );
  return { items: results, summary: summarize(results) };
}

function summarize(items) {
  const s = { measured: 0, pass: 0, fail: 0, manual: 0, skip: 0, min: null };
  for (const it of items) {
    if (it.method === "manual") s.manual++;
    else if (it.method === "skip") s.skip++;
    else {
      s.measured++;
      if (it.pass) s.pass++;
      else s.fail++;
      if (s.min === null || it.ratio < s.min) s.min = it.ratio;
    }
  }
  return s;
}

const failures = (audit) =>
  audit.items.filter((i) => i.method === "measured" && !i.pass).map((i) => `contrast ${i.ratio} < ${i.required}${i.state ? ` (${i.state})` : ""}: <${i.tag}${i.cls ? "." + i.cls : ""}> "${i.text}"`);

module.exports = { reachability, contrastAudit, stateAudit, summarize, failures };
