const { chromium } = require("playwright"),
  fs = require("node:fs/promises"),
  path = require("node:path");
const root = path.resolve(process.argv[2] || "../openrouter-full"),
  local = process.env.REPLICA_ORIGIN || "http://127.0.0.1:8788";
const selected = process.argv.slice(3);
function probe() {
  const rect = (e) => {
    const r = e.getBoundingClientRect();
    return [r.x + scrollX, r.y + scrollY, r.width, r.height].map(Math.round);
  };
  const headings = [
    ...document.querySelectorAll("h1,h2,h3,main [role=heading]"),
  ]
    .filter((e) => e.offsetWidth > 3 && e.offsetHeight > 3)
    .map((e) => {
      const s = getComputedStyle(e);
      return {
        text: e.innerText.trim().replace(/\s+/g, " "),
        rect: rect(e),
        font: [
          s.fontFamily.split(",")[0],
          s.fontSize,
          s.fontWeight,
          s.lineHeight,
          s.letterSpacing,
          s.color,
        ],
      };
    })
    .filter((h) => h.text);
  const samples = [
    ...document.querySelectorAll(
      "main p,main h1,main h2,main h3,main li a,article p,main button,footer a",
    ),
  ]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4 && r.top < innerHeight && r.bottom > 0;
    })
    .map((el) => el.innerText.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return {
    title: document.title,
    height: document.scrollingElement.scrollHeight,
    width: document.scrollingElement.clientWidth,
    top: scrollY,
    headings,
    samples: [...new Set(samples)].slice(0, 50),
    links: document.links.length,
    canvases: document.querySelectorAll("canvas").length,
  };
}
async function measure(page, url) {
  await page.bringToFront();
  let response = await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: 55000,
  });
  await page.locator("body").waitFor();
  await page.waitForTimeout(750);
  await page.evaluate(() =>
    Promise.race([
      document.fonts.ready,
      new Promise((r) => setTimeout(r, 3500)),
    ]),
  );
  // 两侧先走到页尾，让懒加载和虚拟行测高完成，再在相同的顶部状态读数。
  await page.evaluate(async () => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const doc = document.scrollingElement;
    for (let i = 0; i < 1600; i++) {
      const end = doc.scrollHeight - innerHeight;
      const top = scrollY;
      if (top >= end - 1) {
        await pause(180);
        if (scrollY >= doc.scrollHeight - innerHeight - 1) break;
      }
      scrollTo({
        top: Math.min(end, scrollY + innerHeight * 0.85),
        behavior: "instant",
      });
      await pause(180);
      if (scrollY === top && top < end - 1) break;
    }
    scrollTo({ top: 0, behavior: "instant" });
    await pause(950);
  });
  const result = {
    status: response.status(),
    url: page.url(),
    top: await page.evaluate(probe),
    scrolled: [],
  };
  for (const fraction of [0.5, 1]) {
    await page.evaluate(
      (f) =>
        scrollTo({
          top: (document.scrollingElement.scrollHeight - innerHeight) * f,
          behavior: "instant",
        }),
      fraction,
    );
    await page.waitForTimeout(320);
    const s = await page.evaluate(probe);
    result.scrolled.push({
      fraction,
      top: s.top,
      samples: s.samples,
      height: s.height,
    });
  }
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  return result;
}
function compare(a, b) {
  // 同名标题按出现顺序配对，避免把第二个同名章节与第一个章节比较。
  const candidates = new Map();
  for (const h of b.top.headings) {
    if (!candidates.has(h.text)) candidates.set(h.text, []);
    candidates.get(h.text).push(h);
  }
  const pairs = a.top.headings.map((h) => [h, candidates.get(h.text)?.shift()]);
  const errors = pairs
    .filter((p) => p[1])
    .map(([x, y]) =>
      Math.max(...x.rect.map((v, i) => Math.abs(v - y.rect[i]))),
    );
  const font = pairs.filter(
    ([x, y]) => y && JSON.stringify(x.font) === JSON.stringify(y.font),
  ).length;
  const visible = a.scrolled.map((s, i) => {
    const target = b.scrolled[i].samples;
    return {
      observed: s.samples.length,
      matched: s.samples.filter((v) => target.includes(v)).length,
    };
  });
  const heightError = b.top.height - a.top.height;
  return {
    title: a.top.title === b.top.title,
    heightError,
    referenceHeadings: pairs.length,
    matchingHeadings: errors.length,
    within4px: errors.filter((v) => v <= 4).length,
    maxGeometryError: errors.length ? Math.max(...errors) : null,
    fontMatches: font,
    visible,
    layoutPass:
      a.top.title === b.top.title &&
      Math.abs(heightError) <= 4 &&
      pairs.length > 0 &&
      errors.length === pairs.length &&
      errors.every((v) => v <= 4) &&
      font === pairs.length,
    geometryErrors: pairs
      .filter(
        ([x, y]) => !y || x.rect.some((v, i) => Math.abs(v - y.rect[i]) > 4),
      )
      .slice(0, 8)
      .map(([x, y]) => ({ text: x.text, original: x.rect, local: y?.rect })),
  };
}
function installProbe() {
  const count = new WeakMap();
  for (const type of [
    window.WebGLRenderingContext,
    window.WebGL2RenderingContext,
  ])
    if (type)
      for (const name of [
        "drawArrays",
        "drawElements",
        "drawArraysInstanced",
        "drawElementsInstanced",
      ]) {
        const fn = type.prototype[name];
        if (!fn) continue;
        type.prototype[name] = function (...args) {
          count.set(this.canvas, (count.get(this.canvas) || 0) + 1);
          return fn.apply(this, args);
        };
      }
  window.readDraw = (canvas) => count.get(canvas) || 0;
}
async function motion(page) {
  await page.bringToFront();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1800);
  const stage = page.locator("main section canvas").first();
  await stage.waitFor({ timeout: 6000 });
  const mark = stage.locator("xpath=following-sibling::*[1]");
  const before = await mark.locator("img").count();
  await mark.hover({ force: true });
  await mark.click({ force: true });
  await mark
    .locator("canvas")
    .first()
    .waitFor({ timeout: 12000 })
    .catch(() => {});
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(125);
    samples.push(
      await stage.evaluate((c) => {
        const m = c.nextElementSibling.querySelector("canvas");
        return {
          renderer: m?.dataset.engine || m?.dataset.renderer || null,
          draws: m ? window.readDraw(m) : 0,
          transforms: [...c.parentElement.children]
            .slice(3)
            .map((el) => getComputedStyle(el).transform),
        };
      }),
    );
  }
  const last = samples.at(-1);
  return {
    initialImage: before,
    renderer: last.renderer,
    drawCounts: samples.map((s) => s.draws),
    movingNodes: last.transforms.filter(
      (v, i) => new Set(samples.map((s) => s.transforms[i])).size > 1,
    ).length,
  };
}
async function main() {
  const routes = JSON.parse(await fs.readFile(path.join(root, "routes.json")));
  const reportDir = path.join(root, "checks");
  await fs.mkdir(reportDir, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.QA_CHANNEL || "chromium",
    headless: process.env.HEADED_QA !== "1",
  });
  const jobs = selected.includes("--except-home")
    ? routes.filter((r) => r !== "/")
    : selected.length
      ? selected
      : routes;
  let cursor = 0;
  async function task() {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    await ctx.addInitScript(installProbe);
    try {
      while (cursor < jobs.length) {
        const route = jobs[cursor++];
        const name = (route.slice(1).replace(/\//g, "--") || "home") + ".json";
        const file = path.join(reportDir, name);
        const a = await ctx.newPage(),
          b = await ctx.newPage();
        let result;
        const remoteRequests = [],
          errors = [];
        b.on("request", (r) => {
          if (/^https?:/.test(r.url()) && !r.url().startsWith(local + "/"))
            remoteRequests.push(r.url());
        });
        b.on("pageerror", (e) => errors.push(e.message));
        try {
          // 顺序置前，避免原站在后台被冻结、本地却在前台播放动效。
          const original = await measure(a, "https://openrouter.ai" + route);
          const replica = await measure(b, local + route);
          result = {
            route,
            original,
            replica,
            checks: compare(original, replica),
            remoteRequests,
            errors,
          };
          if (route === "/") {
            result.motion = {
              original: await motion(a),
              replica: await motion(b),
            };
            await b.keyboard.press("Control+k");
            result.localSearchOpened =
              (await b.locator("dialog[open]").count()) > 0;
          }
        } catch (e) {
          result = { route, error: e.message };
        }
        result.checkedAt = new Date().toISOString();
        result.browser = browser.version();
        if (
          !result.checks?.layoutPass ||
          remoteRequests.length ||
          errors.length
        )
          process.exitCode = 2;
        await fs.writeFile(file, JSON.stringify(result, null, 2));
        console.log(
          route,
          result.error || [
            result.checks.heightError,
            result.checks.within4px + "/" + result.checks.referenceHeadings,
            result.checks.fontMatches,
          ],
        );
        await a.close();
        await b.close();
      }
    } finally {
      await ctx.close();
    }
  }
  try {
    await task();
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
