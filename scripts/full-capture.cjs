const { chromium } = require("playwright");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  { gzipSync, gunzipSync } = require("node:zlib");
const root = path.resolve(process.argv[2] || "../openrouter-full"),
  base = "https://openrouter.ai";
const key = (route) => route.slice(1).replace(/\/+/g, "--") || "home";
const file = (route) => path.join(root, "captures", key(route) + ".json.gz");
async function run() {
  const discovery = JSON.parse(
    await fs.readFile(path.join(root, "discovery.json")),
  );
  const routes = [
    ...new Set(
      [
        "/",
        ...discovery.single.filter(
          (url) =>
            !/^\/(?:zh-CN|zh-TW|es|pt-BR|de|fr|ja|ko)$/.test(
              new URL(url).pathname,
            ),
        ),
        ...discovery.links
          .filter(
            (x) =>
              x.area !== "body" || /^\/sign-in$/.test(new URL(x.url).pathname),
          )
          .map((x) => x.url),
      ]
        .filter((url) => url === "/" || url.startsWith(base + "/"))
        .map((url) => new URL(url, base).pathname.replace(/\/$/, "") || "/"),
    ),
  ];
  await fs.mkdir(path.join(root, "captures"), { recursive: true });
  await fs.writeFile(
    path.join(root, "routes.json"),
    JSON.stringify(routes, null, 2),
  );
  const selected = process.argv.slice(3);
  const jobs = selected.includes("--refresh")
    ? routes
    : selected.length
      ? selected
      : routes;
  let browser;
  const errors = [];
  async function launch() {
    return chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: process.env.HEADED_QA !== '1',
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      ignoreDefaultArgs: ["--disable-extensions"],
      args: [
        "--enable-unsafe-extension-debugging",
        "--load-extension=" + path.resolve(__dirname, "../chrome"),
      ],
    });
  }
  try {
    for (const [index, route] of jobs.entries()) {
      if (!selected.length && (await fs.stat(file(route)).catch(() => null)))
        continue;
      console.log("采集", index + 1, jobs.length, route);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (!browser) browser = await launch();
          const page = browser.pages()[0];
          const response = await page.goto(base + route, {
            waitUntil: "domcontentloaded",
            timeout: 75000,
          });
          await page.locator("body").waitFor();
          await page.waitForTimeout(950);
          if (response?.status() >= 400)
            throw Error("HTTP " + response.status());
          const session = await browser.browser().newBrowserCDPSession();
          const { targetInfos } = await session.send("Target.getTargets", {
            filter: [{ type: "tab" }],
          });
          const target =
            targetInfos.find((t) => t.url === page.url()) || targetInfos[0];
          const worker =
            browser
              .serviceWorkers()
              .find((w) => w.url().endsWith("/worker.js")) ||
            (await browser.waitForEvent("serviceworker", { timeout: 15000 }));
          await session.send("Extensions.triggerAction", {
            id: new URL(worker.url()).host,
            targetId: target.targetId,
          });
          // 使用真实扩展采集入口。批处理通过 worker 取回输出，避免下载弹窗阻塞后续路由。
          const data = await worker.evaluate(async () => {
            const [tab] = await chrome.tabs.query({
              active: true,
              lastFocusedWindow: true,
            });
            return exportFullTab(tab.id);
          });
          if (!data.nodes?.length) throw Error("空页面");
          data.requestedRoute = route;
          data.httpStatus = response?.status();
          data.capturedAt = new Date().toISOString();
          data.resourceHints = await page.evaluate(() =>
            performance
              .getEntriesByType("resource")
              .filter((r) => /\.(woff2?|ttf)(\?|$)/i.test(r.name))
              .map((r) => r.name),
          );
          const encoded = gzipSync(JSON.stringify(data));
          await fs.writeFile(file(route) + ".partial", encoded);
          await fs.rename(file(route) + ".partial", file(route));
          console.log(
            "完成",
            route,
            data.name,
            data.height,
            data.nodes.length,
            encoded.length,
            data.scrolls.map((s) => s.atBottom),
          );
          await session.detach();
          break;
        } catch (e) {
          console.error("失败", route, e.message);
          if (browser) await browser.close().catch(() => {});
          browser = null;
          if (attempt === 1) errors.push({ route, error: e.message });
        }
      }
    }
  } finally {
    if (browser) await browser.close();
    await fs.writeFile(
      path.join(root, "capture-errors.json"),
      JSON.stringify(errors, null, 2),
    );
  }
  if (errors.length) process.exitCode = 2;
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
