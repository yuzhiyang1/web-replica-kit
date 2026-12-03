// 站点场景提供语义选择器和输入顺序；本脚本负责隔离浏览器状态、对照并保留失败证据。
const { chromium } = require("playwright");
const fs = require("node:fs/promises"),
  path = require("node:path");
const devices = {
  desktop: {
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
  },
  mobile: {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
};
async function measure(browser, url, scenario, profile, side, out) {
  const context = await browser.newContext({
    ...devices[profile],
    colorScheme: "light",
    reducedMotion: "no-preference",
    deviceScaleFactor: 1,
  });
  const page = await context.newPage(),
    states = {},
    errors = [];
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (
      r.status() >= 400 &&
      ["script", "stylesheet", "image", "font", "document"].includes(
        r.request().resourceType(),
      )
    )
      errors.push(r.status() + " " + new URL(r.url()).pathname);
  });
  if (side === "local")
    page.on("request", (r) => {
      if (
        /^https?:/.test(r.url()) &&
        new URL(r.url()).origin !== new URL(url).origin
      )
        errors.push("外部请求 " + new URL(r.url()).origin);
    });
  async function checkpoint(
    name,
    selectors = {},
    facts = {},
    screenshot = false,
    observations = {},
  ) {
    if (Object.hasOwn(states, name)) throw Error("重复检查点 " + name);
    const state = { nodes: {}, facts, observations };
    states[name] = state;
    state.page = await page.evaluate(() => ({
      height: document.documentElement.scrollHeight,
      scrollY,
    }));
    for (const [key, selector] of Object.entries(selectors)) {
      const element = page.locator(selector);
      if ((await element.count()) !== 1)
        throw Error(name + " 缺少唯一元素 " + selector);
      state.nodes[key] = await element.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          s = getComputedStyle(el);
        return {
          text: el.innerText?.trim().replace(/\s+/g, " "),
          rect: [r.x, r.y, r.width, r.height],
          style: [
            s.display,
            s.position,
            s.fontFamily,
            s.fontSize,
            s.fontWeight,
            s.lineHeight,
            s.color,
            s.backgroundColor,
            s.transitionDuration,
            s.transitionTimingFunction,
          ],
        };
      });
    }
    state.facts.noHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    );
    if (screenshot) {
      const file =
        profile + "-" + side + "-" + encodeURIComponent(name) + ".png";
      await page.screenshot({ path: path.join(out, file) });
      state.screenshot = file;
    }
  }
  let error;
  try {
    const res = await page.goto(url, { waitUntil: "load" });
    if (!res?.ok()) throw Error("无法加载目标 " + res?.status());
    await page.evaluate(() => document.fonts.ready);
    await scenario.run({ page, context, profile, checkpoint });
  } catch (e) {
    error = e.message;
  } finally {
    await context.close();
  }
  return { states, errors, error };
}
function compare(reference, local, required) {
  const failures = [],
    checks = [];
  for (const [side, run] of Object.entries({ reference, local })) {
    if (run.error) failures.push(side + " 未完成：" + run.error);
    failures.push(...run.errors.map((e) => side + " " + e));
  }
  for (const name of new Set([
    ...required,
    ...Object.keys(reference.states),
    ...Object.keys(local.states),
  ])) {
    const a = reference.states[name],
      b = local.states[name],
      issues = [];
    let maxError = 0;
    if (!a || !b) issues.push("缺少状态证据");
    else {
      const heightError = Math.abs(a.page.height - b.page.height);
      const scrollError = Math.abs(a.page.scrollY - b.page.scrollY);
      maxError = Math.max(heightError, scrollError);
      if (!Number.isFinite(scrollError) || scrollError > 4)
        issues.push("滚动落点缺测或超差：" + scrollError + " px");
      if (heightError > 4) issues.push("整页高度差 " + heightError + " px");
      for (const k of new Set([
        ...Object.keys(a.facts),
        ...Object.keys(b.facts),
      ]))
        if (a.facts[k] !== true || b.facts[k] !== true)
          issues.push(k + " 未满足");
      for (const key of new Set([
        ...Object.keys(a.nodes),
        ...Object.keys(b.nodes),
      ])) {
        const x = a.nodes[key],
          y = b.nodes[key];
        if (!x || !y) {
          issues.push(key + " 缺少元素");
          continue;
        }
        const delta = Math.max(
          ...x.rect.map((v, i) => Math.abs(v - y.rect[i])),
        );
        maxError = Math.max(maxError, delta);
        if (delta > 4)
          issues.push(key + " 位置或尺寸差 " + delta.toFixed(2) + " px");
        if (
          x.text !== y.text ||
          JSON.stringify(x.style) !== JSON.stringify(y.style)
        )
          issues.push(key + " 文本或样式差异");
      }
    }
    checks.push({ name, pass: !issues.length, maxErrorPx: maxError, issues });
  }
  return {
    pass: !failures.length && checks.length > 0 && checks.every((c) => c.pass),
    failures,
    checks,
  };
}
async function verify(scenario, local, out) {
  await fs.mkdir(out, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.QA_CHANNEL || "chrome",
    headless: process.env.HEADED_QA !== "1",
  });
  const report = {
    source: scenario.source,
    local,
    browser: browser.version(),
    checkedAt: new Date().toISOString(),
    profiles: {},
  };
  try {
    for (const [profile, device] of Object.entries(devices)) {
      const required = scenario.required[profile];
      if (!Array.isArray(required) || !required.length)
        throw Error("请声明 " + profile + " 的必验状态");
      const reference = await measure(
        browser,
        scenario.source,
        scenario,
        profile,
        "original",
        out,
      );
      const replica = await measure(
        browser,
        local,
        scenario,
        profile,
        "local",
        out,
      );
      const comparison = compare(reference, replica, required);
      report.profiles[profile] = { device, reference, replica, ...comparison };
      console.log(
        profile,
        comparison.checks.filter((c) => c.pass).length +
          "/" +
          comparison.checks.length,
        comparison.failures,
        comparison.checks.filter((c) => !c.pass),
      );
    }
    report.pass = Object.values(report.profiles).every((p) => p.pass);
    await fs.writeFile(
      path.join(out, "responsive-runtime.json"),
      JSON.stringify(report, null, 2),
    );
    return report;
  } finally {
    await browser.close();
  }
}
if (require.main === module) {
  const [file, url, out] = process.argv.slice(2);
  if (!file || !url || !out) {
    console.error(
      "用法：node scripts/verify-responsive.cjs 场景.cjs 本地URL 输出目录",
    );
    process.exitCode = 1;
  } else
    verify(require(path.resolve(file)), url, path.resolve(out))
      .then((r) => {
        if (!r.pass) process.exitCode = 2;
      })
      .catch((e) => {
        console.error(e);
        process.exitCode = 1;
      });
}
module.exports = { devices, verify, compare };
