const fs = require("node:fs/promises"),
  path = require("node:path"),
  { gunzipSync } = require("node:zlib");
const root = path.resolve(process.argv[2] || "../openrouter-full"),
  out = path.join(root, "site", "_review");
const esc = (v) =>
  String(v).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
async function read(file) {
  return JSON.parse(await fs.readFile(path.join(root, file), "utf8"));
}
async function main() {
  await fs.mkdir(out, { recursive: true });
  const pages = await read("built.json"),
    receipt = await read("figma-receipt.json"),
    interactions = await read("interactions.json"),
    assets = await read("assets.json");
  const results = [];
  const designLink =
    "https://www.figma.com/design/" +
    encodeURIComponent(receipt.fileKey) +
    "/?node-id=";
  for (const p of pages) {
    const key = p.route.slice(1).replaceAll("/", "--") || "home";
    const qa = await read("checks/" + key + ".json");
    const d = JSON.parse(
      gunzipSync(
        await fs.readFile(path.join(root, "captures", key + ".json.gz")),
      ),
    );
    const frames = receipt.frames.filter(
      (f) => f.name.split(" · ")[0] === p.route,
    );
    let frameHeight = 0;
    for (const f of frames) frameHeight += f.height;
    results.push({
      route: p.route,
      title: p.title,
      landed: p.landed,
      figmaFrames: frames.map((f) => f.id),
      figmaHeight: frameHeight,
      documentHeight: qa.replica?.top.height,
      figmaHeightMatches: frameHeight === qa.replica?.top.height,
      allScrollportsReachedEnd: p.scrolls.every((s) => s.bottom),
      scrollSteps: p.scrolls.reduce((k, s) => k + s.steps, 0),
      virtualRows: d.virtualLists?.reduce((k, s) => k + s.rows, 0) || 0,
      checks: qa.checks,
      error: qa.error,
      externalRequests: qa.remoteRequests?.length,
      scriptErrors: qa.errors?.length,
      report: key + ".json",
    });
    await fs.copyFile(
      path.join(root, "checks", key + ".json"),
      path.join(out, key + ".json"),
    );
  }
  const motion = (await read("checks/home.json")).motion;
  const summary = {
    routes: results.length,
    destinations: new Set(results.map((x) => x.landed)).size,
    figmaFrames: receipt.frames.length,
    localAssets: Object.keys(assets.local).length,
    failedAssets: Object.keys(assets.failed).length,
    strictPass: results.filter((r) => r.checks?.layoutPass).length,
    headings: results.reduce(
      (s, r) => s + (r.checks?.referenceHeadings || 0),
      0,
    ),
    within4: results.reduce((s, r) => s + (r.checks?.within4px || 0), 0),
    noExternalRequests: results.every((r) => r.externalRequests === 0),
    noPageErrors: results.every((r) => r.scriptErrors === 0),
    allScrolled: results.every((r) => r.allScrollportsReachedEnd),
    figmaHeights: results.filter((r) => r.figmaHeightMatches).length,
  };
  const report = {
    viewport: [1440, 900],
    theme: "dark",
    summary,
    motion,
    interactions,
    results,
  };
  await fs.writeFile(
    path.join(root, "acceptance.json"),
    JSON.stringify(report, null, 2),
  );
  const rows = results
    .map((r) => {
      const c = r.checks;
      return (
        '<tr data-status="' +
        (c?.layoutPass ? "pass" : "diff") +
        '"><td><a href="' +
        esc(r.route) +
        '">' +
        esc(r.route) +
        "</a><small>" +
        esc(r.title) +
        "</small></td><td>" +
        (!c ? "测试中断" : c.layoutPass ? "通过" : "有差异") +
        "</td><td>" +
        (c ? c.within4px + " / " + c.referenceHeadings : "—") +
        "</td><td>" +
        (c ? c.heightError + " px" : "—") +
        '</td><td><a href="' +
        designLink +
        r.figmaFrames[0]?.replace(":", "-") +
        '">画框</a> · <a href="' +
        r.report +
        '">实测</a> · <a href="https://openrouter.ai' +
        esc(r.route) +
        '">原站</a></td></tr>'
      );
    })
    .join("");
  const graphics = await fs
    .readFile(path.join(out, "galaxy-runtime.json"), "utf8")
    .then(JSON.parse)
    .catch(() => null);
  const graphicsLine = graphics
    ? '<a href="galaxy-runtime.json">首页 WebGL 运行时对照</a>包括实际着色器、材质、网格绘制、拖动与轨道采样。'
    : "首页绘制与运动记录见逐页报告。";
  const html =
    '<!doctype html><html lang="zh-CN"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>OpenRouter 全站复刻验收</title><style>*{box-sizing:border-box}body{margin:0;background:#101519;color:#e8eeef;font:15px/1.65 system-ui,sans-serif}main{max-width:1080px;margin:auto;padding:48px 22px}h1{font-size:clamp(26px,5vw,44px);line-height:1.15}a{color:#bde89d}p,small{color:#b0bec4}small{display:block}table{width:100%;border-collapse:collapse}td,th{padding:12px 8px;border-bottom:1px solid #334148;text-align:left}select{padding:6px}section{overflow:auto}@media(max-width:700px){table{min-width:680px}}</style><main><h1>OpenRouter 全站复刻验收</h1><p>' +
    summary.routes +
    " 个入口 · " +
    summary.destinations +
    " 个不同落地路径 · " +
    summary.figmaFrames +
    ' 个 Figma 画框。桌面 Chrome，1440 × 900，深色主题。</p><p><a href="/">打开复刻首页</a>　<a href="' +
    designLink +
    receipt.id.replace(":", "-") +
    '">打开 Figma 整站</a></p><p>' +
    summary.strictPass +
    " 个入口通过严格布局检查。逐条配对原站标题，比较坐标和宽高（容差 4 px）、字体、字号、字重、行高、字距、颜色，同时核对浏览器标题和总页高（容差 4 px）。移动端、登录后台及服务端操作未验收。</p><p>首页逐段滚入视口的 " +
    interactions.home.length +
    " 个主要标题，最大几何误差 " +
    Math.max(...interactions.home.map((h) => h.maxError)) +
    " px。" +
    graphicsLine +
    'Figma 链接对应上次静态导入。</p><label>显示 <select id="filter"><option value="">全部入口</option><option value="diff">仅看有差异</option><option value="pass">仅看通过</option></select></label><section><table><thead><tr><th>本地页面</th><th>布局</th><th>标题误差 ≤ 4 px</th><th>整页高度差</th><th>验收依据</th></tr></thead><tbody>' +
    rows +
    '</tbody></table></section></main><script>document.querySelector("select").onchange=e=>document.querySelectorAll("tbody tr").forEach(r=>r.hidden=Boolean(e.target.value && e.target.value!==r.dataset.status))</script></html>';
  await fs.writeFile(path.join(out, "index.html"), html);
  console.log(summary);
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
