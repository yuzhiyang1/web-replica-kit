// 只读取本轮清单中的同源文件；缺失资源显式返回 404，不向原站回源。
const fs = require("node:fs"),
  http = require("node:http"),
  path = require("node:path");
const out = path.resolve(process.argv[2] || "out/lusion");
const manifest = JSON.parse(
  fs.readFileSync(path.join(out, "assets.json"), "utf8"),
);
const entries = new Map(Object.entries(manifest));
const byPath = new Map();
for (const [key, asset] of entries) {
  const pathname = key.split("?")[0];
  if (!byPath.has(pathname)) byPath.set(pathname, asset);
  else if (byPath.get(pathname)?.hash !== asset.hash)
    byPath.set(pathname, null);
}
const csp =
  "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob:; frame-src 'none'; form-action 'none'; object-src 'none'";
const server = http.createServer((req, res) => {
  if (!["HEAD", "GET"].includes(req.method)) {
    res.writeHead(405).end();
    return;
  }
  const u = new URL(req.url, "http://localhost"),
    asset = entries.get(u.pathname + u.search) || byPath.get(u.pathname);
  if (!asset || !/^([0-9a-f]{64})$/.test(asset.hash)) {
    console.warn("missing", u.pathname);
    res.writeHead(404).end();
    return;
  }
  const file = path.join(out, "files", asset.hash),
    headers = {
      "Content-Type": asset.type,
      "Content-Security-Policy": csp,
      "Accept-Ranges": "bytes",
    };
  if (u.pathname === "/") {
    let html = fs.readFileSync(file, "utf8");
    // 静态本地预览不启用统计，也不在用户打开页面时预加载第三方播放器。
    html = html
      .replace(/<script\b[^>]*googletagmanager[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/\sdata-vimeo-id=/g, " data-vimeo-defer data-vimeo-id=");
    res.writeHead(200, headers).end(req.method === "HEAD" ? "" : html);
    return;
  }
  let start = 0,
    end = asset.bytes - 1,
    status = 200;
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!match || (!match[1] && !match[2])) {
      res.writeHead(416, { "Content-Range": "bytes */" + asset.bytes }).end();
      return;
    }
    if (match[1]) {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), end) : end;
    } else start = Math.max(0, asset.bytes - Number(match[2]));
    if (start > end || start >= asset.bytes) {
      res.writeHead(416, { "Content-Range": "bytes */" + asset.bytes }).end();
      return;
    }
    status = 206;
    headers["Content-Range"] = "bytes " + start + "-" + end + "/" + asset.bytes;
  }
  headers["Content-Length"] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === "HEAD" || !asset.bytes) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(file, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
});
server.listen(Number(process.env.LUSION_PORT || 8792), "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + server.address().port + "/"),
);
