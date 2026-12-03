const {openCaptureBrowser, collectPage} = require("./lib/extension-page.cjs");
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
  try {
    for (const [index, route] of jobs.entries()) {
      if (!selected.length && (await fs.stat(file(route)).catch(() => null)))
        continue;
      console.log("采集", index + 1, jobs.length, route);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (!browser) browser = await openCaptureBrowser({viewport:{width:1440,height:900},colorScheme:"dark"});
          const page = browser.pages()[0];
          const response = await page.goto(base + route, {
            waitUntil: "domcontentloaded",
            timeout: 75000,
          });
          await page.locator("body").waitFor();
          await page.waitForTimeout(950);
          if (response?.status() >= 400)
            throw Error("HTTP " + response.status());
          const data = await collectPage(browser,page);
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
