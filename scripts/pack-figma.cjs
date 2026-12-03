const fs = require("node:fs/promises"),
  path = require("node:path");
// 文件头记录总数，后续每行独立编码一个可断点重试的画框。
(async () => {
  const root = path.resolve(process.argv[2] || "../openrouter-full"),
    dir = path.join(root, "figma");
  const files = (await fs.readdir(dir))
    .filter((f) => f.endsWith(".json"))
    .sort();
  const name=process.argv[3] || "OpenRouter.orfig";
  if(path.basename(name)!==name || !name.endsWith(".orfig")) throw Error("需要 .orfig 文件名");
  const out = await fs.open(path.join(root,name), "w");
  try {
    await out.write(
      JSON.stringify({ format: "web-to-figma/2", count: files.length }) + "\n",
    );
    for (const f of files) {
      await out.writeFile(await fs.readFile(path.join(dir, f)));
      await out.write("\n");
    }
  } finally {
    await out.close();
  }
  console.log(files.length + " frames");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
