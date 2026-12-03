const fs = require("node:fs/promises"),
  path = require("node:path"),
  { chromium, devices } = require("playwright");
const { observeRendering } = require("../../scripts/lib/render-activity.cjs");
const { observeDrawnPrograms } = require("../../scripts/lib/drawn-programs.cjs");
const profile = process.argv[2] || "desktop",
  out = path.resolve(process.argv[3] || "out/lusion");
if (!["desktop", "mobile"].includes(profile))
  throw Error("视口应为 desktop 或 mobile");
const local = "http://127.0.0.1:" + (process.env.LUSION_PORT || 8792),
  mobile = profile === "mobile";
async function measure(browser, url, offline) {
  const ctx = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    ...(mobile ? { userAgent: devices["Pixel 7"].userAgent } : {}),
    deviceScaleFactor: 1,
    colorScheme: "light",
    serviceWorkers: "block",
  });
  const page = await ctx.newPage(),
    r = { states: {}, missing: [], external: [], pageErrors: [] };
  page.setDefaultTimeout(15000);
  try {
    await ctx.addInitScript(observeRendering);
    await ctx.addInitScript(observeDrawnPrograms);
    // 断开外网时保留本机回环服务。禁止 Service Worker 绕过网络计数。
    if (offline)
      await ctx.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (["http:", "https:"].includes(u.protocol) && u.origin !== local) {
          r.external.push(u.hostname);
          return route.abort();
        }
        return route.continue();
      });
    page.on("response", (res) => {
      if (res.status() >= 400 && new URL(res.url()).origin === url)
        r.missing.push([res.status(), new URL(res.url()).pathname]);
    });
    page.on("pageerror", (e) => {
      if (!r.pageErrors.includes(e.message))
        r.pageErrors.push(e.message.slice(0, 160));
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 100000 });
    await page.bringToFront();
    await page.waitForFunction(
      () =>
        document.querySelector("#canvas")?.width > 100 &&
        !document.querySelector("#preloader")?.getBoundingClientRect().width,
      null,
      { timeout: 220000, polling: 250 },
    );
    await page.evaluate(() => document.fonts.ready);
    // 加载层退出后导航还有入场动画。等菜单命中且其盒位置连续稳定，再记录首屏。
    let stable = 0,
      previous;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline && stable < 5) {
      const point = await page.evaluate(() => {
        const b = document.querySelector("#header-right-menu-btn");
        const rect = b.getBoundingClientRect(),
          matrix = getComputedStyle(b).transform;
        // 生产代码逐帧写入 translate3d；初始未写入样式与动画结束必须区分。
        const settled =
          b.style.transform.startsWith("translate3d") &&
          matrix !== "none" &&
          Math.abs(new DOMMatrix(matrix).m42) < 0.01;
        return {
          x: rect.x,
          y: rect.y,
          ready:
            settled &&
            b.contains(
              document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2,
              ),
            ),
        };
      });
      stable =
        point.ready &&
        previous &&
        Math.abs(point.x - previous.x) < 0.02 &&
        Math.abs(point.y - previous.y) < 0.02
          ? stable + 1
          : 0;
      previous = point;
      await page.waitForTimeout(140);
    }
    if (stable < 5)
      throw Error("首屏导航未完成入场 " + JSON.stringify(previous));
    const stage = () =>
      page.evaluate(async () => {
        const nodes = {};
        for (const selector of [
          "h1",
          "#canvas",
          "#header-right-menu-btn",
          "#home-hero-visual-container",
        ]) {
          const el = document.querySelector(selector);
          if (!el) throw Error("缺少 " + selector);
          const box = el.getBoundingClientRect(),
            css = getComputedStyle(el);
          nodes[selector] = {
            rect: [box.x, box.y, box.width, box.height],
            font: css.fontFamily,
            size: css.fontSize,
            color: css.color,
          };
        }
        const a = document.querySelector(
            '#header-menu a[data-page="projects"]',
          ),
          b = a.getBoundingClientRect();
        return {
          nodes,
          title: document.querySelector("h1").innerText.trim(),
          menuHit: a.contains(
            document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2),
          ),
          graphics: window.readRenderActivity(),
          programs: await window.sampleDrawnPrograms("#canvas"),
        };
      });
    r.states.ready = await stage();
    await page.screenshot({
      path: path.join(
        out,
        profile + "-" + (offline ? "offline" : "online") + ".jpg",
      ),
      type: "jpeg",
    });
    const menu = page.locator("#header-right-menu-btn"),
      click = () => (mobile ? menu.tap() : menu.click());
    await click();
    await page.waitForTimeout(1400);
    r.states.menu = await stage();
    await click();
    await page.waitForTimeout(1200);
    if (!mobile) {
      await page.mouse.move(850, 510);
      await page.mouse.wheel(0, 750);
    } else {
      const cdp = await ctx.newCDPSession(page),
        time = Date.now() / 1000 - 1;
      try {
        for (let i = 0; i <= 10; i++) {
          await cdp.send("Input.dispatchTouchEvent", {
            type: i ? "touchMove" : "touchStart",
            touchPoints: [{ x: 200, y: 620 - i * 30 }],
            timestamp: time + i * 0.025,
          });
          await page.waitForTimeout(25);
        }
        await page.waitForTimeout(150);
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
          timestamp: time + 0.4,
        });
      } finally {
        await cdp.detach();
      }
    }
    await page.waitForTimeout(2300);
    r.states.scroll = await stage();
    // 真实输入滚到作品区与页脚；记录进入视口的文案、宽高，避免把离屏 DOM 算作验收。
    r.sections = {};
    for (const [name, selector] of [
      ["featured", "#home-featured-title"],
      ["footer", "#footer-middle-contact"],
    ]) {
      const el = page.locator(selector);
      if (name === "footer") {
        await click();
        const contact = page.locator('#header-menu [data-scroll-to="contact"]');
        if (mobile) await contact.tap();
        else await contact.click();
        await page.waitForTimeout(1700);
      }
      for (let i = 0; i < 65; i++) {
        const box = await page.evaluate((sel) => {
            const node = document.querySelector(sel);
            if (!node) return null;
            const b = node.getBoundingClientRect();
            return { y: b.y, height: b.height };
          }, selector),
          h = page.viewportSize().height;
        if (box && box.y < h * 0.9 && box.y + box.height > h * 0.1) {
          r.sections[name] = await el.evaluate((node) => {
            const b = node.getBoundingClientRect();
            return {
              text: node.innerText.trim(),
              width: b.width,
              height: b.height,
            };
          });
          break;
        }
        if (!mobile) await page.mouse.wheel(0, 400);
        else {
          const h = page.viewportSize().height,
            x = page.viewportSize().width * 0.47,
            c = await ctx.newCDPSession(page),
            t = Date.now() / 1000 - 1;
          try {
            for (let n = 0; n <= 6; n++) {
              await c.send("Input.dispatchTouchEvent", {
                type: n ? "touchMove" : "touchStart",
                touchPoints: [{ x, y: h * (0.8 - n * 0.08) }],
                timestamp: t + n * 0.03,
              });
              await page.waitForTimeout(30);
            }
            await c.send("Input.dispatchTouchEvent", {
              type: "touchEnd",
              touchPoints: [],
              timestamp: t + 0.35,
            });
          } finally {
            await c.detach();
          }
        }
        await page.waitForTimeout(200);
      }
    }
    r.types = await page.evaluate(() => {
      const result = {};
      for (const r of performance.getEntriesByType("resource")) {
        const ext = new URL(r.name, location.href).pathname.split(".").at(-1);
        if (/^[a-z0-9]{1,6}$/i.test(ext)) result[ext] = (result[ext] || 0) + 1;
      }
      return result;
    });
  } catch (e) {
    r.error = e.message.slice(0, 250);
    r.lastState = await page
      .evaluate(() => ({
        html: document.documentElement.className,
        buffer: document.querySelector("#canvas")?.width,
        loader: document.querySelector("#preloader")?.innerText,
      }))
      .catch(() => null);
  } finally {
    await ctx.close();
  }
  return r;
}
(async () => {
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const report = {
      date: new Date().toISOString(),
      browser: browser.version(),
      profile,
    };
    for (const [key, url] of [
      ["local", local],
      ["source", "https://lusion.co"],
    ]) {
      report[key] = await measure(browser, url, key === "local");
      console.log(
        key,
        profile,
        report[key].error || "measured",
        report[key].missing,
        report[key].external,
      );
    }
    const a = report.source,
      b = report.local;
    const checks = {};
    let max = 0;
    if (!a.error && !b.error) {
      for (const name of ["ready", "menu", "scroll"]) {
        const x = a.states[name],
          y = b.states[name];
        let matches = true,
          err = 0;
        for (const key of Object.keys(x.nodes)) {
          const n = x.nodes[key],
            m = y.nodes[key];
          err = Math.max(err, ...n.rect.map((v, i) => Math.abs(v - m.rect[i])));
          matches &&=
            n.font === m.font && n.size === m.size && n.color === m.color;
        }
        max = Math.max(max, err);
        checks[name] = {
          pass:
            err <= 4 &&
            matches &&
            x.title === y.title &&
            x.menuHit === (name === "menu") &&
            y.menuHit === (name === "menu"),
          maxRectError: err,
        };
        // 菜单可能遮住画布而暂停绘制；首屏与滚动状态必须测到实际程序。
        checks[name + "Programs"] = {
          pass: !x.programs.unidentified && !y.programs.unidentified &&
            (name === "menu" || x.programs.hashes.length > 0) &&
            JSON.stringify(x.programs.hashes) === JSON.stringify(y.programs.hashes),
          source: x.programs.hashes.length, local: y.programs.hashes.length,
        };
      }
      const draw = (s) =>
        s.graphics.canvases.find((c) => c.id === "canvas")?.calls || 0;
      checks.activeRender = {
        pass: [a, b].every((r) => draw(r.states.scroll) > draw(r.states.ready)),
      };
      checks.scrollMotion = {
        pass: [a, b].every(
          (r) =>
            r.states.ready.nodes.h1.rect[1] - r.states.scroll.nodes.h1.rect[1] >
            40,
        ),
      };
      for (const name of ["featured", "footer"]) {
        const x = a.sections[name],
          y = b.sections[name];
        checks[name] = {
          pass: !!(
            x &&
            y &&
            x.text &&
            x.text === y.text &&
            Math.abs(x.width - y.width) <= 4 &&
            Math.abs(x.height - y.height) <= 4
          ),
        };
      }
    }
    checks.offlineNetwork = {
      pass: !b.error && !b.missing.length && !b.external.length,
    };
    // Vimeo 全片单列为在线依赖，其他运行错误不能随该依赖一起放行。
    const unexpected = [...new Set([...a.pageErrors, ...b.pageErrors])].filter(
      (message) =>
        message !== "There was an error fetching the embed code from Vimeo.",
    );
    checks.pageRuntime = { pass: unexpected.length === 0, unexpected };
    report.checks = checks;
    report.maxRectError = max;
    report.pass =
      !a.error && !b.error && Object.values(checks).every((x) => x.pass);
    await fs.writeFile(
      path.join(out, "verified-" + profile + ".json"),
      JSON.stringify(report, null, 2),
    );
    console.log("RESULT", profile, checks, report.pass);
    if (!report.pass) process.exitCode = 2;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
