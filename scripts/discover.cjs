const { chromium } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = path.resolve(process.argv[2] || "../openrouter-full");
const origin = "https://openrouter.ai";
// 一级入口包括首页全站导航及其中的下拉项，另统计 sitemap 中的单段公开路由。
async function main() {
  await fs.mkdir(root, { recursive: true });
  const browser = await chromium.launch({
    channel: "chromium",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.locator("main h1").first().waitFor();
    const links = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("a[href]")].map((a) => ({
          url: a.href,
          title: a.innerText.trim() || a.getAttribute("aria-label"),
          area: a.closest("header,nav,[role=menu],[role=navigation]")
            ? "nav"
            : a.closest("footer")
              ? "footer"
              : "body",
        })),
      );
    let entries = await links();
    const menus = page.locator(
      "header button,nav button,header [aria-haspopup],nav [aria-haspopup]",
    );
    const buttons = await menus.evaluateAll((list) =>
      list.map((el) => ({
        name: el.textContent.trim() || el.getAttribute("aria-label"),
        popup: el.getAttribute("aria-haspopup"),
        state: el.getAttribute("data-state"),
      })),
    );
    for (let i = 0; i < buttons.length; i++) {
      if (
        !buttons[i].name ||
        /log in|sign in|theme|search|key|account/i.test(buttons[i].name)
      )
        continue;
      const item = menus.nth(i);
      if (!(await item.isVisible())) continue;
      await item.hover().catch(() => {});
      await page.waitForTimeout(300);
      entries.push(...(await links()));
      if (
        buttons[i].popup &&
        (await item.getAttribute("aria-expanded")) !== "true"
      ) {
        await item.click({ timeout: 1500 }).catch(() => {});
        await page.waitForTimeout(220);
        entries.push(...(await links()));
      }
      await page.keyboard.press("Escape");
      await page.mouse.move(10, 500);
    }
    const map = await page.request.get(origin + "/sitemap.xml", {
      timeout: 45000,
    });
    const xml = await map.text();
    let mapUrls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const indexes = mapUrls.filter(
      (url) => url.startsWith(origin + "/") && /\.xml(?:$|\?)/.test(url),
    );
    // 网站索引分文件时只读取静态/页面分片，实体目录单独记录。
    for (const url of indexes.filter((url) =>
      /static|page|main|core|general/i.test(url),
    )) {
      const sub = await page.request.get(url);
      mapUrls.push(
        ...[...(await sub.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
          (m) => m[1],
        ),
      );
    }
    const single = [
      ...new Set(
        mapUrls.filter((s) => {
          try {
            const u = new URL(s);
            return u.origin === origin && /^\/[^/.]+\/?$/.test(u.pathname);
          } catch {
            return false;
          }
        }),
      ),
    ];
    const unique = [
      ...new Map(entries.map((x) => [x.area + x.url, x])).values(),
    ];
    const data = { buttons, indexes, single, links: unique };
    await fs.writeFile(
      path.join(root, "discovery.json"),
      JSON.stringify(data, null, 2),
    );
    console.log(
      JSON.stringify(
        {
          buttons,
          indexes,
          single: single.slice(0, 90),
          singleCount: single.length,
          nav: unique
            .filter((x) => x.area !== "body")
            .map((x) => [x.area, x.title, x.url]),
          body: unique
            .filter((x) => x.area === "body" && x.url.startsWith(origin))
            .map((x) => x.url)
            .filter((x, i, a) => a.indexOf(x) === i)
            .slice(0, 100),
        },
        null,
        1,
      ),
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
