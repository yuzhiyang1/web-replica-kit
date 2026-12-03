// 仅采集已获准使用的公开首页与静态资源；原始内容放在 Git 忽略的 out 目录。
const fs = require("node:fs/promises"),
  path = require("node:path"),
  { createHash, randomUUID } = require("node:crypto");
const { request, devices } = require("playwright");
const {
  openCaptureBrowser,
  collectPage,
} = require("../../scripts/lib/extension-page.cjs");
const { gzipSync } = require("node:zlib");
const out = path.resolve(
    process.argv.slice(2).find((arg) => !arg.startsWith("--")) || "out/lusion",
  ),
  origin = "https://lusion.co";
const hosts = new Set(["lusion.co", "lusion.dev"]);
const staticPath =
  /\.(?:js|mjs|css|woff2?|ttf|svg|webp|avif|png|jpe?g|gif|ico|mp[34]|webm|ogg|wav|buf|bin|json|glb|gltf|exr|ktx2?|wasm|hdr)$/i;
function accept(raw) {
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      hosts.has(u.hostname) &&
      ((u.hostname === "lusion.co" && u.pathname === "/") ||
        staticPath.test(u.pathname))
    );
  } catch {
    return false;
  }
}
async function inventory(profile) {
  const mobile = profile === "mobile",
    context = await openCaptureBrowser({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      ...(mobile ? { userAgent: devices["Pixel 7"].userAgent } : {}),
    });
  const page = context.pages()[0],
    urls = new Set([origin + "/"]);
  let count = 0;
  page.on("request", (r) => {
    if (r.method() === "GET" && accept(r.url())) urls.add(r.url());
  });
  try {
    await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForFunction(
      () =>
        document.querySelector("#canvas")?.width > 100 &&
        !document.querySelector("#preloader")?.getBoundingClientRect().width,
      null,
      { timeout: 240000, polling: 300 },
    );
    const capture = await collectPage(context, page);
    await fs.writeFile(
      path.join(out, profile + "-extension.json.gz"),
      gzipSync(JSON.stringify(capture)),
    );
    count = capture.nodes.length;
    // 真实输入激活懒加载；逐段等待，直到页尾标题出现或连续输入不再改变位置。
    let stopped = 0,
      last = null;
    for (let i = 0; i < 65 && stopped < 4; i++) {
      await page.mouse.wheel(0, 650);
      await page.waitForTimeout(180);
      const y = await page
        .locator("h1")
        .first()
        .evaluate((e) => Math.round(e.getBoundingClientRect().top));
      stopped = y === last ? stopped + 1 : 0;
      last = y;
    }
    await page.waitForTimeout(1800);
    const graphics = await collectPage(context, page, "graphics");
    await fs.writeFile(path.join(out, profile + "-graphics.json"), JSON.stringify(graphics, null, 2));
    // 扩展清单补充本次已看到的素材。带参数的版本沿用网络监听中的原始 URL。
    for (const item of [...graphics.files, ...graphics.resources]) {
      if (!item.queryRedacted && accept(item.url)) urls.add(item.url);
    }
    const links = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "img[src],video[src],source[src],link[href],script[src]",
        ),
      ].map((e) => e.currentSrc || e.src || e.href),
    );
    links.forEach((v) => {
      if (accept(v)) urls.add(v);
    });
  } finally {
    await fs.writeFile(
      path.join(out, profile + "-urls.json"),
      JSON.stringify([...urls].sort(), null, 2),
    );
    await context.close();
  }
  console.log(profile, "requests", urls.size, "capture nodes", count);
}
async function download(urls) {
  const client = await request.newContext({ timeout: 75000 });
  const dir = path.join(out, "files");
  await fs.mkdir(dir, { recursive: true });
  const manifest = {},
    errors = [];
  let cursor = 0;
  try {
    async function worker() {
      while (cursor < urls.length) {
        const raw = urls[cursor++],
          u = new URL(raw),
          key = u.pathname + u.search;
        for (let attempt = 0; attempt < 3; attempt++) {
          let response;
          try {
            response = await client.get(raw, { maxRedirects: 0 });
            if (response.status() !== 200)
              throw Error("HTTP " + response.status());
            const content = await response.body(),
              type =
                response.headers()["content-type"] ||
                "application/octet-stream";
            if (u.pathname !== "/" && type.includes("text/html"))
              throw Error("静态资源返回 HTML");
            const hash = createHash("sha256").update(content).digest("hex");
            const temp = path.join(dir, randomUUID() + ".tmp");
            await fs.writeFile(temp, content);
            await fs.rename(temp, path.join(dir, hash));
            // 本地版 bundle 在 localhost 使用相对 CDN 路径，优先保留线上 CDN 的响应。
            if (!manifest[key] || u.hostname === "lusion.dev")
              manifest[key] = {
                hash,
                type,
                bytes: content.length,
                host: u.hostname,
              };
            break;
          } catch (e) {
            if (attempt === 2)
              errors.push({ url: raw, error: e.message.slice(0, 150) });
          } finally {
            await response?.dispose();
          }
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    await fs.writeFile(
      path.join(out, "download-errors.json"),
      JSON.stringify(errors, null, 2),
    );
    console.log("downloaded", Object.keys(manifest).length, "errors", errors);
    if (!manifest["/"] || errors.length) {
      process.exitCode = 2;
      return;
    }
    // 只有完整采集成功才替换清单，上一版预览仍可使用原有的内容寻址文件。
    const target = path.join(out, "assets.json"),
      temporary = target + "." + randomUUID() + ".tmp";
    await fs.writeFile(temporary, JSON.stringify(manifest, null, 2));
    await fs.rename(temporary, target);
  } finally {
    await client.dispose();
  }
}
(async () => {
  await fs.mkdir(out, { recursive: true });
  if (!process.argv.includes("--use-inventory"))
    await Promise.all(["desktop", "mobile"].map(inventory));
  const all = new Set();
  for (const name of ["desktop", "mobile", "supplement"]) {
    let raw;
    try {
      raw = await fs.readFile(path.join(out, name + "-urls.json"), "utf8");
    } catch (e) {
      if (name === "supplement" && e.code === "ENOENT") continue;
      throw e;
    }
    for (const u of JSON.parse(raw)) if (accept(u)) all.add(u);
  }
  await download([...all]);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
