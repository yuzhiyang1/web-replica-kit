const fs = require("node:fs/promises"),
  path = require("node:path"),
  { gzipSync } = require("node:zlib");
// 将用户在 Chrome 工具栏导出的单页 JSON 接入同一离线构建流程。
(async () => {
  const [, , file, output] = process.argv;
  if (!file || !output)
    throw Error("用法：add-capture.cjs <插件导出.json> <实验目录>");
  const d = JSON.parse(await fs.readFile(file, "utf8"));
  if (d.kind !== "full-page" || d.version !== 2 || !d.nodes?.length)
    throw Error("需要 v2 全页采集文件");
  const origin = new URL(d.source);
  if (!["https:", "http:"].includes(origin.protocol))
    throw Error("无效采集来源");
  const route = origin.pathname.replace(/\/$/, "") || "/",
    key = route.slice(1).replaceAll("/", "--") || "home";
  if (!/^[a-zA-Z0-9._%-]+$/.test(key) || key === "." || key === "..")
    throw Error("不支持此路由名");
  d.requestedRoute = route;
  const root = path.resolve(output),
    dir = path.join(root, "captures");
  await fs.mkdir(dir, { recursive: true });
  const routes = await fs
    .readFile(path.join(root, "routes.json"), "utf8")
    .then(JSON.parse)
    .catch((e) => {
      if (e.code === "ENOENT") return [];
      throw e;
    });
  await fs.writeFile(
    path.join(dir, key + ".json.gz"),
    gzipSync(JSON.stringify(d)),
  );
  await fs.writeFile(
    path.join(root, "routes.json"),
    JSON.stringify([...new Set([...routes, route])], null, 2),
  );
  console.log(route);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
