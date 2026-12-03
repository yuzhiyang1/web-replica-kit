const { chromium } = require("playwright"),
  fs = require("node:fs/promises"),
  path = require("node:path"),
  { gunzipSync } = require("node:zlib");
const root = path.resolve(process.argv[2] || "../openrouter-full"),
  origin = process.env.REPLICA_ORIGIN || "http://127.0.0.1:8788";
// 校准只读本次采集的几何与本地渲染，正式原站验收的报告不会作为输入。
(async () => {
  const browser = await chromium.launch({ channel: "chromium" });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
  });
  await page.addInitScript(() => {
    window.calibratingLayout = true;
  });
  try {
    const chosen = process.argv.slice(3);
    for (const route of chosen.length
      ? chosen
      : JSON.parse(await fs.readFile(path.join(root, "routes.json")))) {
      const key = route.slice(1).replaceAll("/", "--") || "home",
        file = path.join(root, "site", "_pages", key + ".css");
      const css = (await fs.readFile(file, "utf8")).split(
        "/* measured offsets */",
      )[0];
      await fs.writeFile(file, css);
      const d = JSON.parse(
        gunzipSync(
          await fs.readFile(path.join(root, "captures", key + ".json.gz")),
        ),
      );
      await page.goto(origin + route, { waitUntil: "load", timeout: 90000 });
      await page.evaluate(() => document.fonts.ready);
      const rules = await page.evaluate(
        (boxes) => {
          const offsets = new Map(),
            rules = [];
          for (const el of document.querySelectorAll("[data-node]")) {
            const id = +el.dataset.node,
              p = el.parentElement?.closest("[data-node]");
            let [parentX, parentY] = offsets.get(p) || [0, 0];
            const b = boxes[id],
              r = el.getBoundingClientRect(),
              s = getComputedStyle(el);
            const dx = +(b[0] - r.left - parentX).toFixed(2),
              dy = +(b[1] - r.top - parentY).toFixed(2);
            if (
              el.tagName !== "BODY" &&
              el.tagName !== "SVG" &&
              s.display !== "inline" &&
              s.position !== "fixed" &&
              s.position !== "sticky" &&
              s.translate === "none" &&
              s.transform === "none" &&
              r.width > 2 &&
              r.height > 2 &&
              Math.abs(r.width - b[2]) < 2 &&
              Math.abs(r.height - b[3]) < 2 &&
              Math.max(Math.abs(dx), Math.abs(dy)) > 0.65 &&
              Math.max(Math.abs(dx), Math.abs(dy)) < 450 &&
              !el.closest("canvas,[role=img],header") &&
              !el.querySelector("header")
            ) {
              rules.push(
                '[data-node="' + id + '"]{translate:' + dx + "px " + dy + "px}",
              );
              parentX += dx;
              parentY += dy;
            }
            offsets.set(el, [parentX, parentY]);
          }
          return rules;
        },
        d.nodes.map((n) => n.box),
      );
      await fs.appendFile(
        file,
        "/* measured offsets */\n@media(width:" +
          d.viewport[0] +
          "px){" +
          rules.join("\n") +
          "}",
      );
      console.log(route, rules.length);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
