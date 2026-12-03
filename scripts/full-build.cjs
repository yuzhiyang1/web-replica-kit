const fs = require("node:fs/promises"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { gunzipSync } = require("node:zlib");
const { request } = require("playwright");
const root = path.resolve(process.argv[2] || "../openrouter-full"),
  site = path.join(root, "site"),
  assets = path.join(site, "_assets");
const key = (route) => route.slice(1).replace(/\/+/g, "--") || "home";
const escape = (value) =>
  String(value).replace(
    /[&"<>]/g,
    (c) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c],
  );
const tags = new Set(
  "body div section nav main article aside header footer h1 h2 h3 h4 h5 h6 span p pre code kbd samp sub sup strong small em b i s u q cite time br hr a img canvas video figure figcaption blockquote ul ol li dl dt dd details summary table caption colgroup col thead tbody tr th td tfoot form label button input select option textarea progress meter fieldset legend picture".split(
    " ",
  ),
);
const empty = new Set("img input br hr col".split(" "));
const assetFiles = new Map(),
  failed = new Map();
const urlPattern = /url\(\s*["']?([^"')]+)["']?\s*\)/g;
function keyFor(url) {
  return crypto.createHash("sha256").update(url).digest("hex").slice(0, 24);
}
function resource(url) {
  if (!url || url.startsWith("#")) return url;
  if (url.startsWith("data:"))
    return /^data:(image|font)\//.test(url) ? url : "";
  return assetFiles.get(url) || "";
}
function localCss(v) {
  return String(v).replace(
    urlPattern,
    (_, url) => 'url("' + resource(url) + '")',
  );
}
function sheet(styles) {
  return styles
    .map(
      (s, i) =>
        ".c" +
        i +
        "{" +
        Object.entries(s)
          .map(([k, v]) => k + ":" + localCss(v))
          .join(";") +
        "}",
    )
    .join("\n");
}
function sourceLinks(data) {
  const urls = new Set();
  for (const n of data.nodes)
    for (const u of [n.src, n.poster]) if (u) urls.add(u);
  for (const s of [...data.styles, ...data.fonts])
    for (const value of Object.values(s))
      for (const m of String(value).matchAll(urlPattern)) urls.add(m[1]);
  return [...urls].filter((u) => /^https?:\/\//i.test(u));
}
async function acquire(api, urls) {
  let cursor = 0;
  async function next() {
    while (cursor < urls.length) {
      const url = urls[cursor++];
      if (assetFiles.has(url) || failed.has(url)) continue;
      try {
        const parsed = new URL(url);
        if (
          !["https:", "http:"].includes(parsed.protocol) ||
          /^(localhost|127\.|10\.|192\.168\.|\[|169\.254\.)/.test(
            parsed.hostname,
          )
        )
          throw Error("非公开素材地址");
        const response = await api.get(url, {
          timeout: 18000,
          headers: { referer: "https://openrouter.ai/" },
        });
        if (!response.ok()) throw Error("HTTP " + response.status());
        const mime = response.headers()["content-type"]?.split(";")[0] || "";
        const types = {
          "image/svg+xml": "svg",
          "image/png": "png",
          "image/jpeg": "jpg",
          "image/webp": "webp",
          "image/gif": "gif",
          "image/avif": "avif",
          "image/x-icon": "ico",
          "image/vnd.microsoft.icon": "ico",
          "font/woff2": "woff2",
          "font/woff": "woff",
          "font/ttf": "ttf",
          "application/font-woff": "woff",
          "application/font-woff2": "woff2",
        };
        const ext =
          types[mime] ||
          (/\.woff2$/.test(parsed.pathname) &&
          mime === "application/octet-stream"
            ? "woff2"
            : null);
        if (!ext) throw Error("不支持的素材类型 " + mime);
        const name = keyFor(url) + "." + ext;
        await fs.writeFile(path.join(assets, name), await response.body());
        assetFiles.set(url, "/_assets/" + name);
        await response.dispose();
      } catch (e) {
        failed.set(url, e.message);
      }
    }
  }
  await Promise.all(Array.from({ length: 10 }, next));
}
function makePage(d, routes) {
  const extra = [],
    svgCSS = [],
    dimensions = [],
    localUrl = (u) => {
      try {
        const link = new URL(u);
        if (
          link.origin === "https://openrouter.ai" &&
          routes.has(link.pathname.replace(/\/$/, "") || "/")
        )
          return link.pathname + link.search + link.hash;
        return u;
      } catch {
        return "#";
      }
    };
  function draw(id) {
    const n = d.nodes[id],
      tag = tags.has(n.tag) ? n.tag : "div",
      a = n.attrs || {};
    // 采样宽度使用源盒尺寸约束图表、延迟图片与栅格；其他宽度继续使用语义布局。
    const style = d.styles[n.cls],
      [, , w, h] = n.box;
    const block =
      /^(body|main|section|article|aside|div|header|footer|nav|ul|ol|li|h[1-6]|p|img|video|canvas|svg|blockquote|button|form|pre|table|figure|details|summary|dl|dt|dd)$/.test(
        n.tag,
      ) || /flex|grid|block/.test(style.display || "");
    const transform = style.transform || "none";
    if (
      block &&
      w > 1 &&
      h > 1 &&
      (transform === "none" || /^matrix\(1, 0, 0, 1,/.test(transform))
    )
      dimensions.push(
        ".n" +
          id +
          "{box-sizing:border-box;width:" +
          w +
          "px;height:" +
          h +
          "px}",
      );
    const attrs = [
      'class="c' + n.cls + " n" + id + '"',
      'data-node="' + id + '"',
    ];
    if (n.revealOffset)
      attrs.push('data-reveal-offset="' + Number(n.revealOffset) + '"');
    const answer = d.disclosures?.find((item) => item.button === id);
    if (answer) attrs.push('data-answer="' + escape(answer.answer) + '"');
    if (d.virtualLists?.some((list) => list.id === id))
      attrs.push('data-virtual-list=""');
    if (n.anchor) attrs.push('id="' + escape(n.anchor) + '"');
    for (const [k, v] of Object.entries(a))
      if (
        /^(aria-[\w-]+|data-hero-actions|data-hero-copy|role|dir|lang|title|alt|placeholder|scope|rowspan|colspan|datetime|open|start)$/.test(
          k,
        )
      )
        attrs.push(k + '="' + escape(v) + '"');
    if (tag === "a" && n.href)
      attrs.push('href="' + escape(localUrl(n.href)) + '"');
    if (tag === "input") {
      attrs.push('autocomplete="off"');
      const t = (a.type || "text").toLowerCase();
      attrs.push(
        'type="' +
          escape(
            /^(text|search|checkbox|radio|number|range|date|color)$/.test(t)
              ? t
              : "text",
          ) +
          '"',
      );
      if (/password|email/.test(t)) attrs.push("disabled");
    }
    if (tag === "button") attrs.push('type="button"');
    if (n.src) attrs.push('src="' + escape(resource(n.src)) + '"');
    if (n.poster) attrs.push('poster="' + escape(resource(n.poster)) + '"');
    if (n.buffer)
      attrs.push('width="' + n.buffer[0] + '" height="' + n.buffer[1] + '"');
    if (n.bitmap?.startsWith("data:image/")) {
      const name = keyFor(n.bitmap) + ".png";
      extra.push([name, Buffer.from(n.bitmap.split(",")[1], "base64")]);
      attrs.push('data-bitmap="/_assets/' + name + '"');
    }
    for (const pseudo of ["before", "after"])
      if (n[pseudo] !== undefined) {
        const s = d.styles[n[pseudo]];
        svgCSS.push(
          ".n" +
            id +
            "::" +
            pseudo +
            "{" +
            Object.entries(s)
              .map(([k, v]) => k + ":" + localCss(v))
              .join(";") +
            "}",
        );
      }
    if (n.svg) return n.svg.replace(/^<svg\b/, "<svg " + attrs.join(" "));
    const start = "<" + tag + " " + attrs.join(" ") + ">";
    if (empty.has(tag)) return start;
    const content = n.children
      .map((c) => (typeof c === "number" ? draw(c) : escape(c.text)))
      .join("");
    return start + content + "</" + tag + ">";
  }
  const body = draw(0);
  const fontCSS = d.fonts
    .map(
      (f) =>
        "@font-face{font-family:" +
        f.family +
        ";font-style:" +
        (f.style || "normal") +
        ";font-weight:" +
        (f.weight || "normal") +
        ";src:" +
        localCss(f.src) +
        (f.range ? ";unicode-range:" + f.range : "") +
        "}",
    )
    .join("\n");
  const gutter =
    d.viewport[0] - d.nodes[0].box[2] >= 12 ? "scrollbar-gutter:stable;" : "";
  const css =
    "html{height:100%;" +
    gutter +
    "font-size:" +
    d.htmlStyle.fontSize +
    ";color-scheme:" +
    d.htmlStyle.colorScheme +
    ";background:" +
    d.htmlStyle.background +
    "}*,::before,::after{border-width:0}" +
    fontCSS +
    "\n" +
    sheet(d.styles) +
    "\n" +
    svgCSS.join("\n");
  const html =
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'none'; form-action 'none'; object-src 'none'; base-uri 'none'\"><title>" +
    escape(d.name) +
    '</title><link rel="stylesheet" href="/_pages/' +
    key(d.requestedRoute) +
    '.css"><script defer src="/_runtime.js"></script></head>' +
    body +
    "</html>";
  return {
    html,
    css:
      css +
      "\n@media(width:" +
      d.viewport[0] +
      "px){" +
      dimensions.join("\n") +
      "}",
    extra,
  };
}
async function main() {
  await fs.mkdir(assets, { recursive: true });
  await fs.mkdir(path.join(site, "_pages"), { recursive: true });
  const manifestPath = path.join(root, "assets.json");
  const previous = await fs
    .readFile(manifestPath, "utf8")
    .then(JSON.parse)
    .catch(() => ({}));
  for (const [u, p] of Object.entries(previous.local || {}))
    assetFiles.set(u, p);
  const routes = JSON.parse(await fs.readFile(path.join(root, "routes.json")));
  const api = await request.newContext();
  const selected = process.argv.slice(3);
  const built = selected.length
    ? JSON.parse(await fs.readFile(path.join(root, "built.json"))).filter(
        (row) => !selected.includes(row.route),
      )
    : [];
  try {
    for (const route of selected.length ? selected : routes) {
      const packed = await fs
        .readFile(path.join(root, "captures", key(route) + ".json.gz"))
        .catch(() => null);
      if (!packed) continue;
      const d = JSON.parse(gunzipSync(packed));
      await acquire(api, sourceLinks(d));
      const { html, css, extra } = makePage(d, new Set(routes));
      const dir = path.join(site, route.slice(1));
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, "index.html"), html);
      await fs.writeFile(path.join(site, "_pages", key(route) + ".css"), css);
      for (const [name, buffer] of extra)
        await fs.writeFile(path.join(assets, name), buffer);
      built.push({
        route,
        title: d.name,
        landed: new URL(d.source).pathname,
        height: d.height,
        nodes: d.nodes.length,
        scrolls: d.scrolls.map((s) => ({
          height: s.height,
          steps: s.points.length,
          bottom: s.atBottom,
        })),
        warnings: d.warnings,
      });
      console.log(route, d.height, d.nodes.length, assetFiles.size);
      await fs.writeFile(
        manifestPath,
        JSON.stringify(
          {
            local: Object.fromEntries(assetFiles),
            failed: Object.fromEntries(failed),
          },
          null,
          2,
        ),
      );
    }
    // 有经校验的公开绘图源时，重复构建也会恢复首页交互入口。
    const graphics = path.join(root, "graphics-source");
    if (
      (!selected.length || selected.includes("/")) &&
      (await fs.stat(path.join(graphics, "manifest.json")).catch(() => null))
    ) {
      require("node:child_process").execFileSync(process.execPath, [
        path.join(__dirname, "build-galaxy.cjs"),
        graphics,
        site,
      ]);
    }
    await fs.copyFile(
      path.join(__dirname, "../runtime/page.js"),
      path.join(site, "_runtime.js"),
    );
    await fs.writeFile(
      path.join(root, "built.json"),
      JSON.stringify(
        built.sort((a, b) => routes.indexOf(a.route) - routes.indexOf(b.route)),
        null,
        2,
      ),
    );
  } finally {
    await api.dispose();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
