// 构建器把该适配层放进单独的闭包。只注册轨道、配色、厂商目录和三维标志所用的导出。
const modules = new Map();
const registry = {
  s(entries, id) {
    const exports = {};
    for (let i = 0; i < entries.length; i += 3)
      exports[entries[i]] = entries[i + 2];
    modules.set(id, exports);
  },
  i(id) {
    if (!modules.has(id)) throw Error("缺少绘图依赖 " + id);
    return modules.get(id);
  },
};
// 页面其他模块还提供翻译、埋点和账号服务，绘图层仅需要模型输出类别。
modules.set(725072, {
  f(types) {
    const mixed =
      types.some((t) => ["text", "image"].includes(t)) &&
      !types.some((t) =>
        [
          "embeddings",
          "rerank",
          "decisions",
          "speech",
          "transcription",
        ].includes(t),
      );
    const visual = types.includes("video") && !mixed;
    return visual
      ? "video-hours"
      : types.includes("transcription")
        ? "transcribed-characters"
        : "tokens";
  },
});
modules.set(521780, {
  i(gl) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  },
});
modules.set(666158, {
  f: (name) =>
    /swiftshader|llvmpipe|softpipe|software|basic render driver/i.test(name),
});
function mount(scene, draw) {
  const canvas = document.querySelector("main section canvas"),
    group = canvas.parentElement;
  const poster = canvas.nextElementSibling,
    front = poster.nextElementSibling;
  const badges = [...group.children].slice(3);
  const section = canvas.closest("section"),
    heading = section.querySelector("h1");
  const copy =
    section.querySelector("[data-hero-copy]") ||
    heading.closest("div:has(p)") ||
    heading.parentElement;
  // 清除采集时刻的内联显示状态，交给场景按当前文字遮挡和轨道深度重新计算。
  for (const badge of badges) {
    badge.style.opacity = "0";
    badge.style.transform = "none";
  }
  const tip = document.createElement("div");
  tip.style.cssText =
    "position:fixed;top:0;left:0;z-index:40;pointer-events:none;background:#0a1013;color:white;border:1px solid #293033;border-radius:7px;padding:6px 9px;font:13px system-ui;visibility:hidden";
  document.body.append(tip);
  const style = document.createElement("style");
  style.textContent =
    ".galaxy-stage > canvas:first-child + div{position:absolute;left:0;top:0;pointer-events:none;z-index:1}.galaxy-stage > canvas:first-child + div > *{width:100%;height:100%;display:block}";
  document.head.append(style);
  group.classList.add("galaxy-stage");
  document.documentElement.classList.add("dark");
  for (const [name, value] of Object.entries(scene.colors))
    group.style.setProperty(name, value);
  poster.remove();
  const field = registry
    .i(848700)
    .t(scene.catalog, Math.floor(Date.now() / 1000));
  let pending;
  function loadMark() {
    if (!pending)
      pending = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/_galaxy/mark.js";
        script.onload = () => {
          try {
            window.registerGalaxyMark(registry);
            resolve(registry.i(342635).createMark3D());
          } catch (e) {
            reject(e);
          }
        };
        script.onerror = () => reject(Error("三维标志加载失败"));
        document.head.append(script);
      }).catch(() => null);
    return pending;
  }
  // 指针命中、暂停、缩放、前后景遮挡与弹簧复位使用浏览器实际加载的绘图函数。
  const dispose = draw({
    wrap: group,
    canvas,
    front,
    field,
    labels: () => badges,
    copy: () => copy,
    popover: () => tip,
    intro: { boot: 0, labs: 0 },
    isReducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    loadMark,
    pendingMark: null,
    onFirstDraw: () => {
      group.dataset.ready = "true";
    },
    onMarkRenderFailure: (mark) => {
      mark.dispose();
      pending = Promise.resolve(null);
    },
    onModelPress: () => {},
    onHoverChange(hit) {
      if (!hit) {
        tip.style.visibility = "hidden";
        return;
      }
      tip.textContent =
        field.clusters[hit.cluster].name + " · " + hit.model.name;
    },
  });
  window.addEventListener(
    "pagehide",
    (event) => {
      if (!event.persisted) dispose();
    },
    { once: true },
  );
}
