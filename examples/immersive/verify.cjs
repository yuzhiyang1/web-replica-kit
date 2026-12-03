const fs = require("node:fs/promises"),
  path = require("node:path"),
  zlib = require("node:zlib");
const { randomUUID } = require("node:crypto");
const {
  openCaptureBrowser,
  collectPage,
} = require("../../scripts/lib/extension-page.cjs");
const { observeRendering } = require("../../scripts/lib/render-activity.cjs");
const { devices } = require("../../scripts/verify-responsive.cjs");
const sites = {
  drive: "https://bruno-simon.com/",
  studio: "https://lusion.co/",
};
const [name, profile = "desktop", out = "out/immersive"] =
  process.argv.slice(2);
if (!sites[name] || !["desktop", "mobile"].includes(profile))
  throw Error(
    "用法：node examples/immersive/verify.cjs drive|studio desktop|mobile [输出目录]",
  );
const local =
  "http://127.0.0.1:" + (process.env.PORT || 8791) + "/" + name + ".html";
async function measure(url, reference) {
  const device = { ...devices[profile], colorScheme: "light" };
  if (profile === "mobile")
    device.userAgent = require("playwright").devices["Pixel 7"].userAgent;
  const context = await openCaptureBrowser(device),
    page = context.pages()[0];
  const r = { url, checks: {}, errors: [], failedResourceHosts: {} };
  const geometryRequests = new Set();
  // 独立记录成功响应（含素材 CDN）的路径，查询参数不写入报告。
  page.on("response", res => {
    const u = new URL(res.url());
    if (res.ok() && /^https?:$/.test(u.protocol) && !u.username && !u.password &&
        /\.(glb|gltf|ktx2?|buf|wasm|exr|hdr)$/i.test(u.pathname))
      geometryRequests.add(u.origin + u.pathname);
  });
  page.setDefaultTimeout(12000);
  const mark = (key, pass, details) => {
    r.checks[key] = { pass: !!pass, details };
  };
  page.on("pageerror", (e) => {
    if (r.errors.length < 8 && !r.errors.includes(e.message))
      r.errors.push(e.message.slice(0, 150));
  });
  page.on("requestfailed", (q) => {
    const h = new URL(q.url()).hostname;
    r.failedResourceHosts[h] = (r.failedResourceHosts[h] || 0) + 1;
  });
  try {
    await context.addInitScript(observeRendering);
    await page.goto(url, { waitUntil: "commit", timeout: 100000 });
    await page.waitForLoadState("domcontentloaded", { timeout: 100000 });
    await page.bringToFront();
    if (reference && name === "drive") {
      // 正式版未暴露调试实例。地图能响应输入且玩家标记可读，才说明已离开加载场景。
      await page.waitForSelector(".js-map-container .js-player", {
        state: "attached",
        timeout: 90000,
      });
      const deadline = Date.now() + 210000;
      while (Date.now() < deadline) {
        const mode = await page.evaluate(
          () => document.documentElement.className,
        );
        if (mode.includes("input-filter-wandering")) break;
        if (mode.includes("input-filter-menu")) {
          const close = page.locator(".js-menu .js-close:visible").first();
          if (await close.count())
            await close.click({ timeout: 2500 }).catch(() => {});
        } else if (mode.includes("input-filter-intro")) {
          // Enter 为原站公开支持的开始操作；触屏驾驶在下面另行验证。
          await page.keyboard.press("Enter");
        }
        await page.waitForTimeout(900);
      }
      await page.waitForSelector("html.input-filter-wandering", {
        timeout: 2500,
      });
    } else if (reference) {
      await page.waitForFunction(
        () => {
          const c = document.querySelector("#canvas"),
            p = document.querySelector("#preloader");
          return (
            c?.width > 100 &&
            (!p ||
              !p.getBoundingClientRect().width ||
              getComputedStyle(p).visibility === "hidden" ||
              +getComputedStyle(p).opacity < 0.01)
          );
        },
        null,
        { timeout: 240000, polling: 300 },
      );
    } else
      await page.waitForFunction(() =>
        window
          .readRenderActivity()
          .canvases.some((c) => c.width > 100 && c.calls > 0),
      );
    mark("ready", true);
    const sample = () => page.evaluate(() => window.readRenderActivity());
    const start = await sample();
    await page.waitForTimeout(1100);
    const end = await sample();
    const calls = (v) =>
      v.canvases
        .filter((c) => c.width > 100 && c.height > 100)
        .reduce((n, c) => n + c.calls, 0);
    mark(
      "drawing",
      calls(end) > calls(start) ||
        (end.canvases.some((c) => c.api === "webgpu" && c.width > 100) &&
          end.gpuSubmissions > start.gpuSubmissions),
      { start, end },
    );
    const label = name + "-" + profile + "-" + (reference ? "source" : "local");
    await page.screenshot({
      path: path.join(out, label + ".jpg"),
      type: "jpeg",
      timeout: 30000,
    });
    const action = async (loc) =>
      profile === "mobile" ? loc.tap() : loc.click();
    async function touch(dx, dy, hold = 150) {
      const cdp = await context.newCDPSession(page);
      const x = page.viewportSize().width * 0.52,
        y = page.viewportSize().height * 0.68,
        t = Date.now() / 1000 - 1;
      try {
        for (let i = 0; i <= 10; i++) {
          await cdp.send("Input.dispatchTouchEvent", {
            type: i ? "touchMove" : "touchStart",
            touchPoints: [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }],
            timestamp: t + i * 0.025,
          });
          await page.waitForTimeout(25);
        }
        await page.waitForTimeout(hold);
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
          timestamp: t + 0.25 + hold / 1000,
        });
      } finally {
        await cdp.detach();
      }
    }
    if (name === "drive") {
      const map = page.locator(
        reference
          ? '[data-name="map"].is-displayed .js-map-container'
          : "#map:not([hidden])",
      );
      const toggleMap = async () => {
        if (profile === "desktop") await page.keyboard.press("m");
        else
          await action(
            page.locator(reference ? ".js-map-trigger" : "#map-toggle"),
          );
      };
      const pose = () =>
        page.evaluate((ref) => {
          if (!ref)
            return JSON.parse(
              document.querySelector("#chart").dataset.position,
            );
          const marker = document.querySelector(".js-map-container .js-player");
          return marker?.style.left && marker?.style.top
            ? [parseFloat(marker.style.left), parseFloat(marker.style.top)]
            : null;
        }, reference);
      await toggleMap();
      await map.waitFor();
      await page.waitForTimeout(500);
      const before = await pose();
      if (reference && profile === "mobile")
        await action(
          page.locator('[data-name="map"].is-displayed .js-close').first(),
        );
      else await toggleMap();
      await map.waitFor({ state: "hidden" });
      await page.waitForTimeout(600);
      if (profile === "desktop") {
        await page.keyboard.down("ArrowUp");
        await page.waitForTimeout(1800);
        await page.keyboard.up("ArrowUp");
      } else await touch(0, -110, 1700);
      await page.waitForTimeout(500);
      await toggleMap();
      await map.waitFor();
      await page.waitForTimeout(600);
      const after = await pose(),
        distance =
          before && after
            ? Math.hypot(after[0] - before[0], after[1] - before[1])
            : 0;
      mark("vehicleMoved", distance > 0.01, {
        before,
        after,
        distance,
        unit: reference ? "map-percent" : "scene-units",
      });
      mark("mapOpened", await map.isVisible());
    } else {
      const heading = page.locator("h1").first();
      const top = () => heading.evaluate((e) => e.getBoundingClientRect().top);
      const menu = page.locator(reference ? "#header-right-menu-btn" : "#menu");
      const visibleMenu = () =>
        page.evaluate((ref) => {
          const a = document.querySelector(
            ref
              ? '#header-menu a[data-page="projects"]'
              : '#index a[href="#studies"]',
          );
          if (!a) return null;
          const r = a.getBoundingClientRect(),
            s = getComputedStyle(a),
            hit = document.elementFromPoint(
              r.x + r.width * 0.5,
              r.y + r.height * 0.5,
            );
          return {
            top: r.top,
            height: r.height,
            hit:
              r.width > 0 &&
              r.height > 0 &&
              s.visibility !== "hidden" &&
              a.contains(hit),
            target: hit?.id || hit?.tagName,
          };
        }, reference);
      await action(menu);
      await page.waitForTimeout(1300);
      const opened = await visibleMenu();
      await action(menu);
      await page.waitForTimeout(1100);
      const closed = await visibleMenu();
      mark("menuToggle", opened?.hit === true && closed?.hit === false, {
        opened,
        closed,
      });
      const before = await top();
      if (profile === "desktop") {
        await page.mouse.move(
          page.viewportSize().width * 0.73,
          page.viewportSize().height * 0.6,
        );
        await page.mouse.wheel(0, 750);
      } else await touch(0, -300);
      await page.waitForTimeout(2000);
      const after = await top();
      mark("contentScrolled", before - after > 40, { before, after });
      if (profile === "desktop") {
        r.wheelTravel = [{ input: 750, travel: before - after }];
        for (const delta of [80, 240, -120]) {
          const first = await top();
          await page.mouse.wheel(0, delta);
          await page.waitForTimeout(1500);
          r.wheelTravel.push({ input: delta, travel: first - (await top()) });
        }
      }
    }
    // 点击、滚动可能让标签停在其他状态，报告记录采集时机。
    if (reference) {
      const graphics = await collectPage(context, page, "graphics");
      const captured = new Set(graphics.resources.map(item => item.url));
      const missing = [...geometryRequests].filter(request => !captured.has(request));
      r.graphicsInventory = {
        files:graphics.files, resources:graphics.resources, skipped:graphics.skipped,
        observed:geometryRequests.size, missing
      };
      mark("graphicsInventory", geometryRequests.size > 0 && !missing.length &&
        graphics.files.some(f => f.hasSource), {observed:geometryRequests.size, missing});
      const cap = await collectPage(context, page);
      await fs.writeFile(
        path.join(out, label + ".json.gz"),
        zlib.gzipSync(JSON.stringify(cap)),
      );
      r.capture = {
        nodes: cap.nodes.length,
        scrolls: cap.scrolls.map((s) => s.atBottom),
        phase: "after-input",
      };
    }
    r.resources = await page.evaluate(() => {
      const exts = {};
      for (const e of performance.getEntriesByType("resource")) {
        const m = new URL(e.name, location.href).pathname.match(
          /\.([a-z0-9]{1,8})$/i,
        );
        if (m) exts[m[1]] = (exts[m[1]] || 0) + 1;
      }
      return exts;
    });
  } catch (e) {
    r.error = e.message.slice(0, 300);
    r.lastState = await page
      .evaluate(() => ({
        url: location.href,
        classes: document.documentElement.className,
        game: typeof window.game,
        reveal: window.game?.reveal?.step,
        graphics: window.readRenderActivity?.(),
        resources: performance.getEntriesByType("resource").length,
      }))
      .catch(() => null);
  } finally {
    await context.close();
  }
  return r;
}
(async () => {
  await fs.mkdir(out, { recursive: true });
  const results = {
    site: name,
    profile,
    date: new Date().toISOString(),
    scope: "互动机制验证；视觉与场景资产独立制作",
    visualReplica: {status:"not-delivered", reason:"本地为原创场景"},
  };
  for (const [side, url] of [
    ["local", local],
    ["source", sites[name]],
  ]) {
    results[side] = await measure(url, side === "source");
    console.log(
      side,
      name,
      profile,
      JSON.stringify(results[side].checks),
      results[side].error || "",
    );
  }
  const required =
    name === "drive"
      ? ["ready", "drawing", "vehicleMoved", "mapOpened"]
      : ["ready", "drawing", "menuToggle", "contentScrolled"];
  if (
    name === "studio" &&
    results.source.checks.contentScrolled &&
    results.local.checks.contentScrolled
  ) {
    const travel = (side) => {
      const m = results[side];
      const d = m.checks.contentScrolled.details;
      return m.wheelTravel?.map((s) => s.travel) || [d.before - d.after];
    };
    const a = travel("source"),
      b = travel("local");
    const maxErrorPx =
      a.length === b.length
        ? Math.max(...a.map((v, i) => Math.abs(v - b[i])))
        : null;
    results.scrollComparison = {
      source: a,
      local: b,
      maxErrorPx,
      pass: maxErrorPx !== null && maxErrorPx <= 4,
    };
  }
  const passed = ["source", "local"].every(
    (side) =>
      !results[side].error &&
      (side !== "source" || results[side].checks.graphicsInventory?.pass) &&
      required.every((k) => results[side].checks[k]?.pass),
  );
  results.pass =
    passed &&
    results.local.errors.length === 0 &&
    (name !== "studio" || results.scrollComparison?.pass === true);
  const target = path.join(out, name + "-" + profile + ".json"),
    temp = target + "." + randomUUID() + ".tmp";
  await fs.writeFile(temp, JSON.stringify(results, null, 2));
  await fs.rename(temp, target);
  if (!results.pass) process.exitCode = 2;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
