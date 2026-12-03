// 按采集时的 SHA-256 核对本机 HTTP 实际提供的每份静态资源，并验证媒体分段。
const fs = require("node:fs/promises"),
  path = require("node:path"),
  { createHash } = require("node:crypto");
(async () => {
  const dir = path.resolve(process.argv[2] || "out/lusion"),
    origin = "http://127.0.0.1:" + (process.env.LUSION_PORT || 8792);
  const manifest = JSON.parse(
    await fs.readFile(path.join(dir, "assets.json"), "utf8"),
  );
  const errors = [];
  let bytes = 0,
    files = 0,
    mediaRanges = 0;
  for (const [key, item] of Object.entries(manifest)) {
    if (key === "/") continue; // 本地入口去掉了统计脚本。
    const res = await fetch(new URL(key, origin)),
      body = Buffer.from(await res.arrayBuffer());
    if (
      res.status !== 200 ||
      body.length !== item.bytes ||
      createHash("sha256").update(body).digest("hex") !== item.hash
    )
      errors.push(key);
    bytes += body.length;
    files++;
    if (key.endsWith(".mp4")) {
      const part = await fetch(new URL(key, origin), {
        headers: { Range: "bytes=32-95" },
      });
      const content = Buffer.from(await part.arrayBuffer());
      if (part.status !== 206 || !content.equals(body.subarray(32, 96)))
        errors.push(key + " range");
      else mediaRanges++;
    }
  }
  const result = {
    checkedAt: new Date().toISOString(),
    files,
    bytes,
    mediaRanges,
    errors,
  };
  await fs.writeFile(
    path.join(dir, "asset-audit.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(result);
  if (errors.length) process.exitCode = 2;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
