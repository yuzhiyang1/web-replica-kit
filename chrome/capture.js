// 此函数同时由扩展和本地验收脚本执行。只读取指定区域内可见的设计信息。
async function captureRegion(selector) {
  await document.fonts.ready;
  const root = document.querySelector(selector);
  if (!root) throw Error("页面中找不到 " + selector);
  const bounds = root.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  if (
    bounds.width < 1 ||
    bounds.height < 1 ||
    bounds.x < -1 ||
    bounds.right > width + 1 ||
    bounds.y < -1 ||
    bounds.bottom > innerHeight + 1
  )
    throw Error("请滚动至完整可见的区块，或改选较小区域");
  const warnings = [],
    layers = [],
    crops = [];
  const paint = document.createElement("canvas").getContext("2d");
  // 将浏览器的 oklab、hsl 等颜色统一到 sRGB，供 Figma 使用。
  function color(value) {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = value;
    paint.fillRect(0, 0, 1, 1);
    return [...paint.getImageData(0, 0, 1, 1).data];
  }
  function geometry(r) {
    return { x: r.x - bounds.x, y: r.y - bounds.y, w: r.width, h: r.height };
  }
  function visible(r) {
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.right > bounds.left &&
      r.left < bounds.right &&
      r.bottom > bounds.top &&
      r.top < bounds.bottom
    );
  }
  function lines(node, style) {
    const range = document.createRange();
    let offset = 0,
      current;
    for (const char of node.textContent) {
      range.setStart(node, offset);
      offset += char.length;
      range.setEnd(node, offset);
      const r = range.getBoundingClientRect();
      if (!visible(r)) continue;
      if (!current || Math.abs(current.y - (r.y - bounds.y)) > 1) {
        current = {
          type: "text",
          text: "",
          ...geometry(r),
          family: style.fontFamily.split(",")[0].replace(/["']/g, ""),
          size: parseFloat(style.fontSize),
          weight: Number(style.fontWeight),
          spacing: parseFloat(style.letterSpacing) || 0,
          fill: color(style.color),
        };
        current.tag =
          node.parentElement.closest("h1,h2,h3,p,dt,dd,button,a")?.tagName ||
          node.parentElement.tagName;
        layers.push(current);
      }
      current.text += char;
      current.w = Math.max(current.w, r.right - bounds.x - current.x);
    }
  }
  function visit(el) {
    const s = getComputedStyle(el),
      r = el.getBoundingClientRect();
    if (
      !visible(r) ||
      s.visibility === "hidden" ||
      s.display === "none" ||
      Number(s.opacity) === 0
    )
      return;
    // 动态画布及其同组的纹理、品牌节点合成为单个参考图层。
    if (
      el.tagName === "CANVAS" ||
      el.tagName === "IMG" ||
      el.tagName.toLowerCase() === "svg" ||
      (el !== root &&
        el.parentElement === root &&
        el.querySelector("canvas") &&
        !el.querySelector("h1,h2,p,button"))
    ) {
      const index = crops.length;
      // 图形可能从区块外伸入，截取与可见选区的交集。
      const x = Math.max(0, bounds.left, r.left);
      const y = Math.max(0, bounds.top, r.top);
      const w = Math.min(width, bounds.right, r.right) - x;
      const h = Math.min(innerHeight, bounds.bottom, r.bottom) - y;
      if (w <= 0 || h <= 0) return;
      crops.push({
        rect: { x, y, w, h },
        path: path(el),
      });
      layers.push({
        type: "image",
        name: el.getAttribute("aria-label") || el.tagName,
        x: x - bounds.x,
        y: y - bounds.y,
        w,
        h,
        asset: index,
      });
      return;
    }
    const fill = color(s.backgroundColor),
      stroke = color(s.borderTopColor),
      border = parseFloat(s.borderTopWidth);
    if (fill[3] || border)
      layers.push({
        type: "box",
        name: el.getAttribute("aria-label") || el.tagName,
        ...geometry(r),
        fill,
        stroke,
        border,
        radius: parseFloat(s.borderTopLeftRadius) || 0,
      });
    const nodes = [...el.childNodes].sort((a, b) => z(a) - z(b));
    for (const n of nodes) {
      if (n.nodeType === 1) visit(n);
      else if (n.nodeType === 3 && n.textContent.trim()) lines(n, s);
    }
  }
  function z(n) {
    return n.nodeType === 1 ? parseInt(getComputedStyle(n).zIndex) || 0 : 0;
  }
  function path(el) {
    const indices = [];
    while (el !== root) {
      indices.unshift([...el.parentElement.children].indexOf(el));
      el = el.parentElement;
    }
    return indices;
  }
  let bg = [255, 255, 255, 255];
  for (let p = root; p; p = p.parentElement) {
    const c = color(getComputedStyle(p).backgroundColor);
    if (c[3]) {
      bg = c;
      break;
    }
  }
  visit(root);
  return {
    version: 1,
    name: document.title,
    source: location.origin + location.pathname,
    selector,
    width: bounds.width,
    height: bounds.height,
    viewport: [width, innerHeight],
    background: bg,
    layers,
    crops,
    warnings,
  };
}
// 临时隐藏兄弟元素以单独截取图形区域；超时会自动恢复页面。
function isolateGraphic(selector, path, reset) {
  const key = "__localDesignCaptureRestore";
  if (globalThis[key]) globalThis[key]();
  if (reset) return;
  const root = document.querySelector(selector);
  let el = path.reduce((p, i) => p.children[i], root);
  const prev = [];
  while (el && el !== document.body) {
    for (const s of el.parentElement.children)
      if (s !== el && s.style) {
        prev.push([
          s,
          s.style.getPropertyValue("visibility"),
          s.style.getPropertyPriority("visibility"),
        ]);
        s.style.setProperty("visibility", "hidden", "important");
      }
    el = el.parentElement;
  }
  const restore = () => {
    clearTimeout(timer);
    for (const [s, v, p] of prev) s.style.setProperty("visibility", v, p);
    delete globalThis[key];
  };
  const timer = setTimeout(restore, 8000);
  globalThis[key] = restore;
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
  );
}
