const fs = require("node:fs/promises");
const path = require("node:path");
// 校验 Figma 实际创建的图层，保留浏览器原字体，避免把编辑器的替代字体写回网页。
function readDesign(capture, frame) {
  if (
    !frame ||
    frame.width !== capture.width ||
    frame.height !== capture.height ||
    frame.layers.length !== capture.layers.length
  )
    throw Error("请提供与这份采集匹配的 Figma 画框回执");
  return capture.layers.map((layer, index) => {
    const node = frame.layers[index];
    const text = layer.type === "text";
    if (
      node.kind !== (text ? "TEXT" : "RECTANGLE") ||
      Math.abs(node.x - layer.x) > 0.1 ||
      (text && (node.text !== layer.text || node.size !== layer.size)) ||
      (!text &&
        (Math.abs(node.width - layer.w) > 0.1 ||
          Math.abs(node.height - layer.h) > 0.1 ||
          Math.abs(node.y - layer.y) > 0.1)) ||
      (layer.type === "image" && node.fill !== "IMAGE")
    )
      throw Error("第 " + (index + 1) + " 个图层与采集不一致");
    return text ? { ...layer, text: node.text, size: node.size } : layer;
  });
}
// 根据采集与画框共同提供的排版数据校准已有响应式网站，并保留基线中的 WebGL 交互。
async function build(capture, frame, baseline, output) {
  const realBase = await fs.realpath(baseline);
  const target = path.resolve(output);
  if (
    target === realBase ||
    target.startsWith(realBase + path.sep) ||
    realBase.startsWith(target + path.sep)
  )
    throw Error("输出目录须独立于基线");
  const html = await fs.readFile(path.join(realBase, "index.html"), "utf8");
  const verified = readDesign(capture, frame);
  const heading = verified.filter((l) => l.type === "text" && l.tag === "H1");
  const desc = verified.filter((l) => l.type === "text" && l.tag === "P");
  if (!heading.length || !desc.length || !html.includes("home-hero-heading"))
    throw Error("未找到 OpenRouter 首屏语义");
  const escape = (s) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const content = (lines) => escape(lines.map((l) => l.text.trim()).join(" "));
  const region =
    /(<h1\b[^>]*id="home-hero-heading"[^>]*>)[\s\S]*?(<\/h1>\s*<p\b[^>]*>)[\s\S]*?(<\/p>)/;
  if (!region.test(html)) throw Error("基线中的首屏结构已变化");
  const updated = html.replace(
    region,
    (m, h, p, end) => h + content(heading) + p + content(desc) + end,
  );
  await fs.mkdir(target, { recursive: true });
  await fs.cp(realBase, target, { recursive: true });
  await fs.writeFile(path.join(target, "index.html"), updated);
}
module.exports = { build };
