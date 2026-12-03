const fs = require("node:fs/promises"),
  path = require("node:path"),
  http = require("node:http");
const { execFile } = require("node:child_process"),
  { promisify } = require("node:util"),
  { gzipSync } = require("node:zlib");
const {
  collectPage,
  openCaptureBrowser,
} = require("../../scripts/lib/extension-page.cjs");
const { verify, devices } = require("../../scripts/verify-responsive.cjs");
const scenario = require("./scenario.cjs"),
  { render } = require("./components.cjs");
const out = path.resolve(process.argv[2] || "out/carousel"),
  site = path.join(out, "site");
// 从浏览器读取各组件的内容模型。脚本和整段页面 HTML 均不作为复刻实现。
function extract() {
  const text = (el, selector) => el.querySelector(selector).textContent.trim();
  return {
    title: document.title,
    slides: [...document.querySelectorAll(".carousel-item")].map((el) => ({
      title: text(el, "h1"),
      text: text(el, "p"),
      action: text(el, "a"),
    })),
    cards: [...document.querySelectorAll(".marketing .col-lg-4")].map((el) => ({
      title: text(el, "h2"),
      text: text(el, "p"),
      action: text(el, "a"),
    })),
    features: [...document.querySelectorAll(".featurette")].map((el) => ({
      title: el.querySelector("h2").firstChild.textContent.trim(),
      accent: text(el, "h2 span"),
      text: text(el, ".lead"),
    })),
    copyright: document
      .querySelector("footer p:last-child")
      .firstChild.textContent.trim(),
    icons: [...document.querySelectorAll("symbol")].map((s) => ({
      id: s.id,
      box: s.getAttribute("viewBox") || "0 0 16 16",
      paths: [...s.querySelectorAll("path")].map((p) => p.getAttribute("d")),
    })),
    sheets: [...document.querySelectorAll("link[rel=stylesheet]")].map(
      (l) => l.href,
    ),
    inline: [...document.querySelectorAll("head style")]
      .map((s) => s.textContent)
      .join("\n"),
  };
}
async function capture() {
  const pages = [];
  for (const [profile, device] of Object.entries(devices)) {
    const context = await openCaptureBrowser({
      ...device,
      colorScheme: "light",
    });
    try {
      const page = context.pages()[0],
        res = await page.goto(scenario.source, { waitUntil: "load" });
      if (!res.ok()) throw Error("参考页返回 HTTP " + res.status());
      const capture = await collectPage(context, page);
      if (
        !capture.nodes?.length ||
        !capture.scrolls?.length ||
        !capture.scrolls.every((s) => s.atBottom)
      )
        throw Error("整页采集不完整 " + profile);
      await fs.writeFile(
        path.join(out, profile + ".json.gz"),
        gzipSync(JSON.stringify(capture)),
      );
      pages.push({
        route: "/",
        name: "Carousel · " + profile,
        viewport: device.viewport,
        isMobile: device.isMobile,
        colorScheme: "light",
        height: capture.height,
        batch: "Bootstrap Carousel",
        background: [255, 255, 255, 255],
      });
      if (profile !== "desktop") continue;
      const data = await page.evaluate(extract);
      if (
        data.slides.length !== 3 ||
        data.cards.length !== 3 ||
        data.features.length !== 3
      )
        throw Error("原站组件数量变化，请检查适配器");
      for (const [filename, suffix] of [
        ["bootstrap.css", "/bootstrap.min.css"],
        ["carousel.css", "/carousel.css"],
      ]) {
        const url = data.sheets.find((s) =>
          new URL(s).pathname.endsWith(suffix),
        );
        if (!url || new URL(url).origin !== new URL(scenario.source).origin)
          throw Error("缺少同源样式 " + filename);
        const response = await context.request.get(url);
        if (
          !response.ok() ||
          !response.headers()["content-type"]?.includes("css")
        )
          throw Error("无效样式 " + url);
        await fs.writeFile(path.join(site, filename), await response.body());
      }
      await fs.writeFile(path.join(site, "example.css"), data.inline);
      await fs.writeFile(path.join(site, "index.html"), render(data));
      await fs.copyFile(
        path.join(__dirname, "controller.js"),
        path.join(site, "controller.js"),
      );
      await fs.copyFile(
        path.join(__dirname, "NOTICE.txt"),
        path.join(site, "NOTICE.txt"),
      );
      await fs.writeFile(
        path.join(out, "components.json"),
        JSON.stringify(data, null, 2),
      );
    } finally {
      await context.close();
    }
  }
  await fs.writeFile(
    path.join(out, "built.json"),
    JSON.stringify(pages, null, 2),
  );
}
async function main() {
  await fs.mkdir(site, { recursive: true });
  await capture();
  const types = {
    "index.html": "text/html",
    "bootstrap.css": "text/css",
    "carousel.css": "text/css",
    "example.css": "text/css",
    "controller.js": "text/javascript",
    "NOTICE.txt": "text/plain",
  };
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const file = pathname === "/" ? "index.html" : pathname.slice(1);
    if (!Object.hasOwn(types, file)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const data = await fs.readFile(path.join(site, file));
      res
        .writeHead(200, { "Content-Type": types[file] + "; charset=utf-8" })
        .end(data);
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const local = "http://127.0.0.1:" + server.address().port;
    const evidence = await verify(scenario, local, out);
    for (const [script, ...args] of [
      ["full-figma.cjs"],
      ["pack-figma.cjs", "Carousel.orfig"],
    ]) {
      const cmd = path.join(__dirname, "../../scripts", script);
      await promisify(execFile)(process.execPath, [cmd, out, ...args], {
        env: { ...process.env, REPLICA_ORIGIN: local },
      });
    }
    console.log(
      "预览目录",
      site,
      "；验收报告",
      path.join(out, "responsive-runtime.json"),
    );
    if (!evidence.pass) process.exitCode = 2;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
