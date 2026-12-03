const http = require("node:http"),
  fs = require("node:fs/promises"),
  path = require("node:path");
// 只向回环地址提供示例文件和 Three.js 的两个 ESM 构建文件。
const files = new Map(
  ["drive.html", "studio.html", "scene.css", "drive.js", "studio.js"].map(
    (f) => ["/" + f, path.join(__dirname, f)],
  ),
);
for (const name of ["three.module.js", "three.core.js"])
  files.set(
    "/vendor/" + name,
    path.join(path.dirname(require.resolve("three")), name),
  );
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (!files.has(pathname)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await fs.readFile(files.get(pathname));
    const type = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
    }[path.extname(pathname)];
    res
      .writeHead(200, {
        "Content-Type": type + "; charset=utf-8",
        "Cache-Control": "no-store",
      })
      .end(data);
  } catch {
    res.writeHead(500).end();
  }
});
server.listen(Number(process.env.PORT || 8791), "127.0.0.1", () =>
  console.log(
    "http://127.0.0.1:" + server.address().port + "/{drive,studio}.html",
  ),
);
