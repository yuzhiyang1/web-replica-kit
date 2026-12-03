// 适配本次 Chrome 验证过的公开绘图模块。构建时按内容校验，站点升级后须重新检查依赖与接口。
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const [sourceDir, siteDir] = process.argv.slice(2);
const manifest = JSON.parse(
  fs.readFileSync(path.join(sourceDir, "manifest.json")),
);
function verified(hash) {
  const entry = manifest.files.find((file) => file.sha256 === hash);
  if (!entry) throw Error("绘图脚本已更新，需要重新检查适配器");
  const source = fs.readFileSync(
    path.join(sourceDir, path.basename(new URL(entry.url).pathname)),
    "utf8",
  );
  if (crypto.createHash("sha256").update(source).digest("hex") !== hash)
    throw Error("脚本校验失败");
  return source;
}
function between(source, start, end) {
  const a = source.indexOf(start),
    b = source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw Error("无法识别已检查的绘图函数");
  return source.slice(a + start.length, b);
}
const galaxy = verified(
  "d23236535570aef15dad8a41a81150966caa8d6141d455f8be8b4e2c534544f5",
);
const mark = verified(
  "b4d194c4b2605f853650c1ac489de396827f1d58db24ff3d8bccfafa546d7c60",
);
const publicData = JSON.parse(
  fs.readFileSync(path.join(sourceDir, "scene.json")),
);
const assets = JSON.parse(
  fs.readFileSync(path.join(siteDir, "..", "assets.json")),
).local;
const poster =
  assets["https://openrouter.ai/images/home/galaxy-mark-dark.webp"];
if (!poster) throw Error("缺少首次交互之前显示的标志图像");
const math = between(
  galaxy,
  '503069,558421,452409,848700,286353,e=>{"use strict";',
  "},725072,e=>",
);
const markStart =
  mark.indexOf('342635,e=>{"use strict";') + '342635,e=>{"use strict";'.length;
const markBody = mark.slice(markStart, mark.lastIndexOf("}]);"));
const draw =
  "function(e){var t;" +
  between(galaxy, "let a=function(e){var t;", "}({wrap:t,canvas:n") +
  "}";
// 将图库的静态图和动态画布分别接回本地资源，保留原来的首帧、透明拾取区和懒加载。
const localDraw = draw.replace(
  'o.src=e?"/images/home/galaxy-mark-dark.webp":"/images/home/galaxy-mark-light.webp"',
  "o.src=" + JSON.stringify(poster),
);
const host = fs.readFileSync(
  path.join(__dirname, "../runtime/galaxy-host.js"),
  "utf8",
);
const stringify = JSON.stringify;
const boot =
  "(()=>{\n" +
  host +
  "\nconst scene=" +
  stringify(publicData) +
  ";\n" +
  "const e=registry;\n" +
  math +
  "\n;mount(scene," +
  "(()=>{const c=e.i(558421),d=e.i(848700),h=e.i(286353),m=e.i(503069),g=[28,36,52],f='single_tap',p='double_tap';return " +
  localDraw +
  "})());})();";
const dir = path.join(siteDir, "_galaxy");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "scene.js"), boot);
fs.writeFileSync(
  path.join(dir, "mark.js"),
  "window.registerGalaxyMark=function(e){" + markBody + "};",
);
fs.writeFileSync(
  path.join(dir, "sources.json"),
  stringify(
    manifest.files.filter(
      (x) =>
        x.tags.includes("galaxy-mark") ||
        x.tags.includes("MeshPhysicalMaterial"),
    ),
    null,
    2,
  ),
);
let html = fs.readFileSync(path.join(siteDir, "index.html"), "utf8");
if (!html.includes('src="/_galaxy/scene.js"'))
  html = html.replace(
    "</head>",
    '<script defer src="/_galaxy/scene.js"></script></head>',
  );
fs.writeFileSync(path.join(siteDir, "index.html"), html);
