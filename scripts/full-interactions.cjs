const { chromium } = require("playwright"),
  fs = require("node:fs/promises"),
  path = require("node:path");
const root = path.resolve(process.argv[2] || "../openrouter-full"),
  local = process.env.REPLICA_ORIGIN || "http://127.0.0.1:8788";
// 实际逐段滚动首页，并点击本地导航、筛选模型、展开再收起问答。
async function sections(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await page.locator("main h1").first().waitFor();
  const results = [];
  for (const heading of await page.locator("main h1,main h2").all()) {
    const text = (await heading.innerText()).trim();
    const box = await heading.boundingBox();
    if (!box || box.width <= 2) continue;
    await heading.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await page.waitForTimeout(800);
    results.push(
      await heading.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          s = getComputedStyle(el);
        return {
          text: el.innerText.trim(),
          box: [r.x, r.y + scrollY, r.width, r.height].map(Math.round),
          font: s.fontFamily.split(",")[0],
          fontSize: s.fontSize,
        };
      }),
    );
  }
  return results;
}
(async () => {
  const browser = await chromium.launch({
    channel: "chromium",
    headless: false,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
    });
    const a = await sections(page, "https://openrouter.ai/"),
      b = await sections(page, local + "/");
    const home = a.map((x) => {
      const y = b.find((h) => h.text === x.text);
      return {
        text: x.text,
        original: x.box,
        local: y?.box,
        maxError: y
          ? Math.max(...x.box.map((v, i) => Math.abs(v - y.box[i])))
          : null,
      };
    });
    await page.goto(local);
    await page.keyboard.press("Control+k");
    await page.locator("dialog input").fill("pricing");
    await page
      .locator("dialog a")
      .filter({ hasText: "Pricing" })
      .first()
      .click();
    const navigation =
      new URL(page.url()).pathname.replace(/\/$/, "") === "/pricing";
    const q = page.locator("button[data-answer]").first();
    await q.click();
    const answer = await page
      .locator("[data-local-answer]")
      .first()
      .innerText();
    await q.click();
    const folded = (await page.locator("[data-local-answer]").count()) === 0;
    await page.goto(local + "/models/");
    const list = page.locator("[data-virtual-list]"),
      input = page.getByPlaceholder("Search models...");
    const total = await list.locator(":scope > *").count();
    await input.fill("deepseek");
    const filtered = await list.locator(":scope > :visible").count();
    await input.fill("");
    const restored = await list.locator(":scope > :visible").count();
    const result = {
      home,
      navigation,
      faq: { answer: answer.slice(0, 180), folded },
      modelSearch: { total, filtered, restored },
      passed:
        navigation &&
        !!answer &&
        folded &&
        filtered > 0 &&
        filtered < total &&
        restored === total,
    };
    await fs.writeFile(
      path.join(root, "interactions.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(result);
    if (!result.passed) process.exitCode = 2;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
