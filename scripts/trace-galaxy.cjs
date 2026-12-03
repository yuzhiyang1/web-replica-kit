// 在实际页面触发徽标懒加载，仅读取该页公开同源 JS 的响应正文。
const { chromium } = require("playwright");
const fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
(async () => {
  const out = path.resolve(process.argv[2]);
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({
    channel: "chrome",
    headless: false,
    args: [],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    const files = [],
      pending = [];
    page.on("response", (res) => {
      const u = new URL(res.url());
      if (
        res.status() !== 200 ||
        u.origin !== "https://openrouter.ai" ||
        !u.pathname.endsWith(".js")
      )
        return;
      pending.push(
        (async () => {
          const body = await res.body(),
            hash = crypto.createHash("sha256").update(body).digest("hex");
          const code = body.toString(),
            tags = [
              "galaxy-mark",
              "MeshPhysicalMaterial",
              "ExtrudeGeometry",
              "clearcoat",
              "iridescence",
              "getPointAt",
              "orbitRadius",
              "y:24",
              "translateY(24px)",
            ].filter((x) => code.includes(x));
          files.push({ url: res.url(), sha256: hash, size: body.length, tags });
          if (tags.length)
            await fs.writeFile(path.join(out, path.basename(u.pathname)), body);
        })().catch((e) => console.error(e.message)),
      );
    });
    await page.goto("https://openrouter.ai/", {
      waitUntil: "domcontentloaded",
    });
    const field = page.locator("main section canvas").first(),
      mark = field.locator("xpath=following-sibling::*[1]");
    await page.bringToFront();
    await page.waitForTimeout(2800);
    await mark.hover({ force: true });
    await mark.click({ force: true });
    await mark.locator("canvas").waitFor({ timeout: 40000 });
    const scene = await page
      .locator("main section canvas")
      .first()
      .evaluate((canvas) => {
        // 仅读取当前可视化组件公开展示的目录和配色，不导出 React 树或其他组件状态。
        const group = canvas.parentElement;
        const key = Object.keys(group).find((k) =>
          k.startsWith("__reactFiber$"),
        );
        let fiber = group[key];
        while (fiber && !fiber.memoizedProps?.catalog?.labs)
          fiber = fiber.return;
        if (!fiber) throw Error("首页目录的适配器与当前组件不匹配");
        const props = fiber.memoizedProps,
          style = getComputedStyle(group);
        const pick = (obj, keys) =>
          Object.fromEntries(
            keys.filter((k) => Object.hasOwn(obj, k)).map((k) => [k, obj[k]]),
          );
        return {
          copy: props.copySelector,
          colors: Object.fromEntries(
            ["--foreground", "--background", "--primary"].map((k) => [
              k,
              style.getPropertyValue(k),
            ]),
          ),
          catalog: {
            labs: props.catalog.labs.map((x) =>
              pick(x, ["key", "author", "name", "iconUri"]),
            ),
            models: props.catalog.models.map((x) =>
              pick(x, [
                "lab",
                "name",
                "slug",
                "variant",
                "created",
                "weeklyTokens",
                "weeklyVideoSeconds",
                "weeklyTranscribedCharacters",
                "outputModalities",
              ]),
            ),
          },
        };
      });
    // 可选的扩展导出必须与实际网络响应同源且同散列，缓存版本不一致时明确报错。
    const pluginPath = process.argv[3];
    console.log(
      scene.catalog.labs.length,
      scene.catalog.models.length,
      scene.copy,
      scene.colors,
    );
    await fs.writeFile(path.join(out, "scene.json"), JSON.stringify(scene));
    await page.waitForTimeout(1000);
    await Promise.all(pending);
    if (pluginPath) {
      const evidence = JSON.parse(await fs.readFile(pluginPath, "utf8"));
      if (
        evidence.kind !== "visual-sources" ||
        new URL(evidence.page).origin !== "https://openrouter.ai"
      )
        throw Error("不是目标页面的绘图采集包");
      for (const observed of files.filter(
        (f) =>
          f.tags.includes("galaxy-mark") ||
          f.tags.includes("MeshPhysicalMaterial"),
      )) {
        const match = evidence.files.find(
          (f) => f.url === observed.url && f.sha256 === observed.sha256,
        );
        if (
          !match?.source ||
          crypto.createHash("sha256").update(match.source).digest("hex") !==
            observed.sha256
        )
          throw Error("插件导出与实际执行的绘图模块不一致，请先激活动效再采集");
        await fs.writeFile(
          path.join(out, path.basename(new URL(observed.url).pathname)),
          match.source,
        );
      }
    }
    await fs.writeFile(
      path.join(out, "manifest.json"),
      JSON.stringify({ browser: browser.version(), files }, null, 2),
    );
    console.log(
      files.length,
      files
        .filter((f) => f.tags.length)
        .map((f) => [path.basename(new URL(f.url).pathname), f.tags, f.size]),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
