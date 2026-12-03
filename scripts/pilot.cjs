const { chromium } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const { build } = require("./build.cjs");

const [mode, output, baseline] = process.argv.slice(2);
const out = path.resolve(output || "../openrouter-pilot");
const extension = path.resolve(__dirname, "../chrome");
const visual = mode === "visual";
const captureFile = path.join(
  out,
  visual ? "visual-sources.json" : "openrouter.capture.json",
);
const receiptFile = path.join(out, "figma-inspection.json");
const viewport = { width: 1440, height: 900 };

async function serve(dir) {
  const mime = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
  };
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, "http://localhost").pathname;
      const file = path.resolve(
        dir,
        "." + decodeURIComponent(pathname === "/" ? "/index.html" : pathname),
      );
      if (!file.startsWith(dir + path.sep)) throw Error();
      const body = await fs.readFile(file);
      res.setHeader(
        "Content-Type",
        mime[path.extname(file)] || "application/octet-stream",
      );
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

// 在页面创建渲染器之前注册观测。只累计绘制次数，在各自画布上分别统计。
function observeRenderCalls() {
  const counters = new WeakMap();
  for (const renderer of [
    window.WebGLRenderingContext,
    window.WebGL2RenderingContext,
  ]) {
    if (!renderer) continue;
    for (const name of [
      "drawElements",
      "drawArrays",
      "drawElementsInstanced",
      "drawArraysInstanced",
    ]) {
      const method = renderer.prototype[name];
      if (!method) continue;
      renderer.prototype[name] = function (...args) {
        counters.set(this.canvas, (counters.get(this.canvas) || 0) + 1);
        return method.apply(this, args);
      };
    }
  }
  window.readDesignDrawCount = (canvas) => counters.get(canvas) || 0;
}

// 依据 OpenRouter 首屏的语义元素和标志容器取样；原站结构变化时让检查失败。
function probe() {
  const heading = document.querySelector("main h1");
  const section = heading.closest("section");
  const field = section.querySelector("canvas");
  const mark = field.nextElementSibling;
  function textStyle(element) {
    const s = getComputedStyle(element);
    const r = element.getBoundingClientRect();
    return {
      text: element.innerText.replace(/\s+/g, " ").trim(),
      bounds: [r.x, r.y, r.width, r.height],
      family: s.fontFamily
        .split(",")[0]
        .replace(/["']/g, "")
        .trim()
        .toLowerCase(),
      size: s.fontSize,
      weight: s.fontWeight,
      lineHeight: s.lineHeight,
      spacing: s.letterSpacing,
      color: s.color,
    };
  }
  const markCanvas = mark.querySelector("canvas");
  return {
    heading: textStyle(heading),
    description: textStyle(section.querySelector("p")),
    stage: [field.width, field.height],
    mark:
      markCanvas?.dataset.engine ||
      mark.querySelector("img")?.getAttribute("src"),
    z: getComputedStyle(mark).zIndex,
    draws: window.readDesignDrawCount(markCanvas),
    nodes: [...field.parentElement.children]
      .slice(3)
      .map((node) => node.style.transform),
  };
}

async function audit(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });
  const stage = page.locator("main section canvas").first();
  await stage.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  const before = await page.evaluate(probe);
  const mark = stage.locator("xpath=following-sibling::*[1]");
  await mark.hover({ force: true });
  await mark.click({ force: true });
  await page.waitForFunction(
    () =>
      document
        .querySelector("main section canvas")
        ?.nextElementSibling?.querySelector("canvas[data-engine]"),
    {},
    { timeout: 30000 },
  );
  const samples = [];
  for (let i = 0; i < 16; i++) {
    await page.waitForTimeout(150);
    samples.push(await page.evaluate(probe));
  }
  const last = samples.at(-1);
  return {
    heading: last.heading,
    description: last.description,
    stage: last.stage,
    initialMark: before.mark,
    activeMark: last.mark,
    z: last.z,
    nodeCount: last.nodes.length,
    changedNodes: last.nodes.filter(
      (_, i) => new Set(samples.map((s) => s.nodes[i])).size > 1,
    ).length,
    drawCounts: samples.map((s) => s.draws),
    samples: samples.length,
  };
}

async function captureLive(ctx, page) {
  await page.goto("https://openrouter.ai/", {
    waitUntil: "domcontentloaded",
    timeout: 90000,
  });
  await page.locator("main section canvas").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500);
  if (visual) {
    const mark = page
      .locator("main section canvas")
      .first()
      .locator("xpath=following-sibling::*[1]");
    await mark.hover({ force: true });
    await mark.click({ force: true });
    await mark.locator("canvas").waitFor({ timeout: 35000 });
  }
  // 驱动测试 Chrome 的工具栏、弹窗按钮及实际下载，权限与手动操作相同。
  const session = await ctx.browser().newBrowserCDPSession();
  const { targetInfos } = await session.send("Target.getTargets", {
    filter: [{ type: "tab" }],
  });
  const target =
    targetInfos.find((t) => t.url === page.url()) ||
    (targetInfos.length === 1 && targetInfos[0]);
  if (!target) throw Error("找不到原站活动标签页");
  const worker =
    ctx.serviceWorkers().find((w) => w.url().endsWith("/worker.js")) ||
    (await ctx.waitForEvent("serviceworker"));
  await session.send("Extensions.triggerAction", {
    id: new URL(worker.url()).host,
    targetId: target.targetId,
  });
  const popupUrl = new URL("popup.html", worker.url()).href;
  let popup;
  for (let attempt = 0; attempt < 40 && !popup; attempt++) {
    popup = (await session.send("Target.getTargets")).targetInfos.find(
      (t) => t.url === popupUrl,
    );
    if (!popup) await page.waitForTimeout(100);
  }
  if (!popup) throw Error("扩展弹窗未打开");
  const { sessionId } = await session.send("Target.attachToTarget", {
    targetId: popup.targetId,
    flatten: false,
  });
  const downloadDir = await fs.mkdtemp(path.join(out, ".capture-"));
  try {
    await session.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloadDir,
    });
    await session.send("Target.sendMessageToTarget", {
      sessionId,
      message: JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: {
          expression: visual
            ? "document.querySelector('#visual').click()"
            : "document.querySelector('#capture').click()",
        },
      }),
    });
    const file = path.join(
      downloadDir,
      visual ? "visual-sources.json" : "web-design.capture.json",
    );
    let data;
    for (let attempt = 0; attempt < 180 && !data; attempt++) {
      try {
        data = await fs.readFile(file, "utf8");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await page.waitForTimeout(500);
      }
    }
    if (!data) throw Error("扩展没有导出文件，请查看弹窗反馈");
    const capture = JSON.parse(data);
    if (
      visual &&
      !capture.files?.some((f) => f.tags.includes("createMark3D") && f.source)
    )
      throw Error("导出缺少激活后的三维标志源码");
    if (!visual && !capture.layers?.length) throw Error("采集结果没有图层");
    await fs.writeFile(captureFile, data);
    console.log(
      captureFile,
      visual
        ? capture.files.length + " scripts"
        : capture.layers.length + " layers",
    );
  } finally {
    // 仅移除本次 mkdtemp 创建的临时下载目录。
    if (
      path.dirname(path.resolve(downloadDir)) !== out ||
      !path.basename(downloadDir).startsWith(".capture-")
    )
      throw Error("下载目录无效");
    await fs.rm(downloadDir, { recursive: true, force: true });
  }
}

async function main() {
  if (!["capture", "visual", "verify"].includes(mode))
    throw Error(
      "pilot.cjs capture <输出目录> 或 verify <输出目录> <基线 dist>",
    );
  if (mode === "verify" && !baseline)
    throw Error("请指定已有的 OpenRouter 响应式基线目录");
  await fs.mkdir(out, { recursive: true });
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: false,
    viewport,
    colorScheme: "dark",
    ...(mode !== "verify"
      ? {
          ignoreDefaultArgs: ["--disable-extensions"],
          args: [
            "--enable-unsafe-extension-debugging",
            "--load-extension=" + extension,
          ],
        }
      : {}),
  });
  let server;
  try {
    const page = ctx.pages()[0];
    if (mode !== "verify") return await captureLive(ctx, page);
    const capture = JSON.parse(await fs.readFile(captureFile, "utf8"));
    const frame = JSON.parse(await fs.readFile(receiptFile, "utf8"));
    const site = path.join(out, "site");
    await build(capture, frame, path.resolve(baseline), site);
    server = await serve(site);
    await ctx.addInitScript(observeRenderCalls);
    const original = await audit(page, "https://openrouter.ai/");
    const local = await audit(
      await ctx.newPage(),
      "http://127.0.0.1:" + server.address().port,
    );
    const sameText = (a, b) =>
      Object.keys(a).every((key) =>
        key === "bounds"
          ? a.bounds.every((n, i) => Math.abs(n - b.bounds[i]) <= 1)
          : a[key] === b[key],
      );
    const drawing = (s) => s.drawCounts.at(-1) > s.drawCounts[0];
    const checks = {
      heading: sameText(original.heading, local.heading),
      description: sameText(original.description, local.description),
      stage: JSON.stringify(original.stage) === JSON.stringify(local.stage),
      stacking: original.z === local.z,
      initialState:
        !!original.initialMark && original.initialMark === local.initialMark,
      nodeCount: original.nodeCount === local.nodeCount,
      movement: original.changedNodes > 0 && local.changedNodes > 0,
      engine:
        original.activeMark === local.activeMark &&
        /three/i.test(local.activeMark),
      draws: drawing(original) && drawing(local),
    };
    await fs.writeFile(
      path.join(out, "runtime.json"),
      JSON.stringify(
        {
          date: new Date().toISOString(),
          browser: ctx.browser().version(),
          viewport,
          figmaFrame: frame.id,
          verifiedLayers: frame.layers.length,
          original,
          local,
          checks,
        },
        null,
        2,
      ),
    );
    console.log(checks);
    if (Object.values(checks).includes(false)) process.exitCode = 2;
  } finally {
    if (server) server.close();
    await ctx.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
