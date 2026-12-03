// 汇总已执行的浏览器测量。退出码 0 表示本次范围全部通过，2 表示有差异或缺少证据。
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function accept(root, options) {
  const items = [];
  const missing = "未验证";
  function read(file) {
    try {
      return JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT" || error instanceof SyntaxError) return null;
      throw error;
    }
  }
  function record(name, evidence, status, detail) {
    items.push({ name, evidence, status, detail });
  }
  function check(name, file, values) {
    const entries = Object.entries(values);
    const failed = entries.filter(([, v]) => v === false).map(([k]) => k);
    const absent = entries.filter(([, v]) => typeof v !== "boolean").map(([k]) => k);
    const status = failed.length ? "有差异" : absent.length ? missing : "通过";
    record(name, file, status, { failed, missing: absent });
  }
  const routes = read("routes.json");
  const validRoutes = Array.isArray(routes) && routes.length > 0 && routes.every(
    (r) => typeof r === "string" && /^\/(?:[\w-]+(?:\/[\w-]+)*)?$/.test(r)
  );
  if (!validRoutes) record("页面清单", "routes.json", missing, "缺少有效的入口清单");
  const receipt = options.has("--figma") ? read("figma-receipt.json") : null;
  let webgl = options.has("--webgl") || fs.existsSync(path.join(root, "graphics-source"));
  for (const route of validRoutes ? new Set(routes) : []) {
    const file = "checks/" + (route.slice(1).replaceAll("/", "--") || "home") + ".json";
    const qa = read(file);
    if (qa?.route !== route || qa.error) {
      record(route, file, missing, qa?.error || "缺少该入口的浏览器测量");
    } else {
      check(route, file, {
        布局: qa.checks?.layoutPass,
        页面异常: Array.isArray(qa.errors) ? qa.errors.length === 0 : null,
        外部请求: Array.isArray(qa.remoteRequests) ? qa.remoteRequests.length === 0 : null,
      });
      if (qa.motion?.original?.renderer) webgl = true;
    }
    // 只有交付范围包含 Figma 时，才按各段画框总高核对本次页面高度。
    if (options.has("--figma")) {
      const frames = receipt?.frames?.filter(f => f.name?.split(" · ")[0] === route);
      const height = qa?.replica?.top?.height;
      const measured = frames?.length && frames.every(f => Number.isFinite(f.height)) && Number.isFinite(height);
      check("Figma " + route, "figma-receipt.json", {
        画框总高: measured ? frames.reduce((sum,f) => sum + f.height, 0) === height : null
      });
    }
  }
  const interactions = read("interactions.json");
  const headings = interactions?.home;
  check("滚动与交互", "interactions.json", {
    导航问答及模型筛选: interactions?.passed,
    入场后的标题: Array.isArray(headings) && headings.length
      ? headings.every(h => Number.isFinite(h.maxError) && h.maxError <= 4) : null,
  });
  if (webgl) {
    const file = "site/_review/galaxy-runtime.json";
    const checks = read(file)?.checks;
    const keys = ["shaders","material","meshes","movement","orbits","relativePhase"];
    check("首页 WebGL", file, Object.fromEntries(keys.map(k => [k, checks?.[k]])));
  }
  const status = items.some(i => i.status === "有差异") ? "有差异"
    : items.some(i => i.status === missing) ? missing : "通过";
  const report = { status, summarizedAt: new Date().toISOString(), mode: "已有运行时证据汇总",
    scope: { routes: validRoutes ? new Set(routes).size : null, webgl, figma: options.has("--figma") }, items };
  const file = path.join(root, "final-acceptance.json");
  const temp = file + "." + randomUUID() + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(report, null, 2));
  fs.renameSync(temp, file);
  console.log(status, file);
  for (const item of items.filter(i => i.status !== "通过")) console.log(item.name, item.status, item.detail);
  return status === "通过" ? 0 : 2;
}

const [out, ...flags] = process.argv.slice(2);
if (!out || flags.some(f => !["--webgl","--figma"].includes(f))) {
  console.error("用法：node scripts/accept.cjs OUT [--webgl] [--figma]");
  process.exitCode = 1;
} else {
  process.exitCode = accept(path.resolve(out), new Set(flags));
}
