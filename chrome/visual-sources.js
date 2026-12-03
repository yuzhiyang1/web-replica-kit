// 工具栏主动触发。只检查当前页已经加载的同源静态 JS，不发送凭据、不读取存储、不执行采集到的源码。
async function captureVisualSources() {
  const urls = new Set([...document.scripts].map((script) => script.src));
  // 以浏览器已有的资源计时条目编目。图片与二进制容器的具体用途需从绘图调用确认。
  const entries = performance.getEntriesByType("resource");
  const assets = new Map();
  const kinds = {
    glb:"model", gltf:"model", obj:"model", fbx:"model",
    ktx:"texture", ktx2:"texture", basis:"texture", hdr:"texture", exr:"texture",
    buf:"buffer", bin:"buffer", wasm:"wasm", wgsl:"shader", glsl:"shader",
    vert:"shader", frag:"shader", png:"image", jpg:"image", jpeg:"image",
    webp:"image", avif:"image", mp4:"video", webm:"video"
  };
  for (const entry of entries) {
    urls.add(entry.name);
    const u = new URL(entry.name, location.href);
    if (!/^https?:$/.test(u.protocol) ||
        u.username || u.password) continue;
    const ext = u.pathname.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
    if (!Object.hasOwn(kinds, ext)) continue;
    const key = u.origin + u.pathname;
    // 版本化的模型和纹理常带查询参数。只登记路径，不落盘参数值，也不重发请求。
    const old = assets.get(key);
    assets.set(key, {url:key, kind:kinds[ext], status:entry.responseStatus || null,
      sameOrigin: u.origin === location.origin, queryRedacted: Boolean(u.search || old?.queryRedacted)});
  }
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
        "createShaderModule",
        "createRenderPipeline",
        "GPUShaderStage",
        "WebGPURenderer",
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
    resources: [...assets.values()].sort((a, b) => a.url.localeCompare(b.url)),
    files,
    skipped,
  };
}
