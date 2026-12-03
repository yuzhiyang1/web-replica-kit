const fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { chromium } = require("playwright");
const root = path.resolve(process.argv[2] || "../openrouter-full"),
  origin = process.env.REPLICA_ORIGIN || "http://127.0.0.1:8788";
// 本适配器仅从本轮采集生成的本地站点排版。正文/标题为原生文字，复杂图形输出为分块底图。
function extractText(home) {
  const layers = [],
    colors = new Map(),
    paint = document.createElement("canvas").getContext("2d");
  function rgba(value) {
    if (colors.has(value)) return colors.get(value);
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = value;
    paint.fillRect(0, 0, 1, 1);
    const c = Array.from(paint.getImageData(0, 0, 1, 1).data);
    colors.set(value, c);
    return c;
  }
  const candidates = home ? "h1,h2,h3,p,dt,dd,button,a" : "h1,h2,h3";
  let fontProbe = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode,
      el = text.parentElement;
    if (
      !text.textContent.trim() ||
      !el?.closest(candidates) ||
      el.closest("svg,style,script,dialog") ||
      el.closest('[aria-hidden="true"]')
    )
      continue;
    const s = getComputedStyle(el);
    if (
      s.visibility !== "visible" ||
      !el.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      }) ||
      el.getBoundingClientRect().width < 2
    )
      continue;
    const family = s.fontFamily.split(",")[0].trim().replace(/["']/g, "");
    if (
      /^(system-ui|sans-serif|serif|monospace|ui-[\w-]+)$/i.test(family) &&
      !el.dataset.figmaFontProbe
    )
      el.dataset.figmaFontProbe = String(++fontProbe);
    const range = document.createRange();
    let offset = 0,
      line;
    const runs = [];
    for (const char of text.textContent) {
      range.setStart(text, offset);
      offset += char.length;
      range.setEnd(text, offset);
      const r = range.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.right <= 0 || r.left >= innerWidth)
        continue;
      if (!line || Math.abs(r.y - line.y) > 1) {
        line = {
          type: "text",
          text: "",
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          family,
          fontProbe: el.dataset.figmaFontProbe,
          size: parseFloat(s.fontSize),
          weight: parseFloat(s.fontWeight) || 400,
          spacing: parseFloat(s.letterSpacing) || 0,
          fill: rgba(s.color),
        };
        runs.push(line);
      }
      line.text += char;
      line.w = Math.max(line.w, r.right - line.x);
    }
    for (const r of runs) if (r.text.trim()) layers.push(r);
    if (runs.length) el.dataset.hideText = "";
  }
  return layers;
}
// CSS 通用族在不同系统会映射到不同字体。只有浏览器明确返回单一实际字体时才替换。
async function resolvePlatformFonts(cdp, lines) {
  const ids = [...new Set(lines.map((line) => line.fontProbe).filter(Boolean))];
  if (!ids.length) return;
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument");
  const families = new Map();
  for (const id of ids) {
    const { nodeId } = await cdp.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: '[data-figma-font-probe="' + id + '"]',
    });
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    const used = [
      ...new Set(
        fonts.filter((f) => f.glyphCount > 0).map((f) => f.familyName),
      ),
    ];
    if (used.length === 1) families.set(id, used[0]);
  }
  for (const line of lines) {
    line.family = families.get(line.fontProbe) || line.family;
    delete line.fontProbe;
  }
}
async function main() {
  const pages = JSON.parse(await fs.readFile(path.join(root, "built.json")));
  const folder = path.join(root, "figma");
  await fs.mkdir(folder, { recursive: true });
  const browser = await chromium.launch({
    channel: "chromium",
    headless: true,
  });
  try {
    for (const [index, item] of pages.entries()) {
      const only = process.argv
        .slice(3)
        .filter((value) => value.startsWith("/"));
      if (only.length && !only.includes(item.route)) continue;
      const key = item.route.slice(1).replaceAll("/", "--") || "home";
      if (
        process.argv.includes("--resume") &&
        (await fs
          .stat(
            path.join(
              folder,
              String(index).padStart(2, "0") +
                "-" +
                key +
                "-" +
                Math.ceil(item.height / 24000) +
                ".json",
            ),
          )
          .catch(() => null))
      )
        continue;
      console.log("排版", item.route);
      const page = await browser.newPage({
        viewport: item.viewport || { width: 1440, height: 900 },
        isMobile: item.isMobile || false,
        hasTouch: item.isMobile || false,
        colorScheme: item.colorScheme || "dark",
        reducedMotion: "reduce",
      });
      await page.goto(origin + item.route, {
        waitUntil: "load",
        timeout: 120000,
      });
      await page.evaluate(() => document.fonts.ready);
      // 超长虚拟列表用本地生成的行按当前切片挂载，避免截一片时重新绘制所有模型。
      const virtual = await page.evaluate(() => {
        const list = document.querySelector("[data-virtual-list]");
        if (!list) return false;
        const rows = [...list.children].map((el) => {
          const r = el.getBoundingClientRect();
          return { el, y: r.top + scrollY, h: r.height };
        });
        list.replaceChildren();
        window.mountDesignTile = (y, h) =>
          list.replaceChildren(
            ...rows
              .filter((r) => r.y < y + h && r.y + r.h > y)
              .map((r) => r.el),
          );
        return true;
      });
      const text = await page.evaluate(extractText, item.route === "/");
      const cdp = await page.context().newCDPSession(page);
      await resolvePlatformFonts(cdp, text);
      await page.addStyleTag({
        content:
          "[data-hide-text]{-webkit-text-fill-color:transparent!important;text-shadow:none!important}*{caret-color:transparent!important}",
      });
      const { height, width } = await page.evaluate(() => ({
        height: document.scrollingElement.scrollHeight,
        width: Math.round(document.body.getBoundingClientRect().width),
      }));
      for (let start = 0, part = 1; start < height; start += 24000, part++) {
        const h = Math.min(24000, height - start),
          images = [],
          layers = [];
        for (let y = 0; y < h; y += 2000) {
          const tileHeight = Math.min(2000, h - y);
          if (virtual)
            await page.evaluate(
              ([y, h]) => window.mountDesignTile(y, h),
              [start + y, tileHeight],
            );
          const shot = await cdp.send("Page.captureScreenshot", {
            format: "jpeg",
            quality: 86,
            fromSurface: true,
            captureBeyondViewport: true,
            clip: { x: 0, y: start + y, width, height: tileHeight, scale: 1 },
          });
          layers.push({
            type: "image",
            name: "区块 " + (start + y) + "–" + (start + y + tileHeight),
            x: 0,
            y,
            w: width,
            h: tileHeight,
            asset: images.length,
          });
          images.push("data:image/jpeg;base64," + shot.data);
        }
        for (const t of text)
          if (t.y >= start && t.y < start + h)
            layers.push({ ...t, y: t.y - start });
        const name =
          (item.name && item.viewport ? item.name : item.route) +
          (height > 24000
            ? " · " + part + "/" + Math.ceil(height / 24000)
            : "");
        const packet = {
          version: 1,
          name,
          width,
          height: h,
          background: item.background || [3, 8, 10, 255],
          assets: images,
          layers,
          batch: item.batch || "OpenRouter · 全页采集",
          partKey:
            (item.viewport ? key + "-" + item.viewport.width : key) +
            "-" +
            part,
        };
        packet.signature = crypto
          .createHash("sha256")
          .update(JSON.stringify(packet))
          .digest("hex");
        const target = path.join(
          folder,
          String(index).padStart(2, "0") + "-" + key + "-" + part + ".json",
        );
        const prior = await fs
          .readFile(target, "utf8")
          .then(JSON.parse)
          .catch(() => null);
        if (prior?.signature && prior.signature !== packet.signature)
          packet.previousSignature = prior.signature;
        await fs.writeFile(target, JSON.stringify(packet));
        console.log("写入", key, part);
      }
      await cdp.detach();
      await page.close();
      console.log(item.route, height, text.length);
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
