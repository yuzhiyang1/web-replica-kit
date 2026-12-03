// 工具栏主动触发。只检查当前页已经加载的同源静态 JS，不发送凭据、不读取存储、不执行采集到的源码。
async function captureVisualSources() {
  const urls = new Set([...document.scripts].map((script) => script.src));
  for (const entry of performance.getEntriesByType("resource"))
    urls.add(entry.name);
  const files = [],
    skipped = [];
  for (const value of urls) {
    if (!value) continue;
    const url = new URL(value, location.href);
    if (
      url.origin !== location.origin ||
      !/\.m?js$/.test(url.pathname) ||
      url.search ||
      url.username ||
      url.password
    )
      continue;
    try {
      const response = await fetch(url.href, {
        credentials: "omit",
        redirect: "error",
        cache: "force-cache",
      });
      if (!response.ok) throw Error(String(response.status));
      const bytes = await response.arrayBuffer();
      const source = new TextDecoder().decode(bytes);
      const tags = [
        "galaxy-mark",
        "MeshPhysicalMaterial",
        "ExtrudeGeometry",
        "createMark3D",
        "shaderMaterial",
        "gl_Position",
        "requestAnimationFrame",
        "iridescence",
      ].filter((token) => source.includes(token));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const sha256 = Array.from(new Uint8Array(digest), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      files.push({
        url: url.href,
        sha256,
        size: bytes.byteLength,
        tags,
        ...(tags.some((tag) => tag !== "requestAnimationFrame")
          ? { source }
          : {}),
      });
    } catch (error) {
      skipped.push({ url: url.href, error: String(error.message) });
    }
  }
  return {
    kind: "visual-sources",
    version: 1,
    page: location.origin + location.pathname,
    files,
    skipped,
  };
}
