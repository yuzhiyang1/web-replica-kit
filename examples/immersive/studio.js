import * as T from "./vendor/three.module.js";
const renderer = new T.WebGLRenderer({
  canvas: document.querySelector("#world"),
  antialias: true,
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(36, 1, 0.1, 100);
scene.background = new T.Color(0x191523);
camera.position.z = 9;
// 在本地绘制摄影棚灯箱的反射环境，不依赖远程 HDR 或原站的模型。
const panel = document.createElement("canvas");
panel.width = 512;
panel.height = 256;
const ctx = panel.getContext("2d");
ctx.fillStyle = "#282130";
ctx.fillRect(0, 0, 512, 256);
for (const [x, y, w, h, c] of [
  [18, 25, 70, 185, "#ffd8c4"],
  [185, 15, 96, 28, "#eff8ff"],
  [285, 0, 39, 195, "#bb96ff"],
  [385, 65, 100, 90, "#fff7cf"],
]) {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
}
const env = new T.CanvasTexture(panel);
env.mapping = T.EquirectangularReflectionMapping;
env.colorSpace = T.SRGBColorSpace;
scene.environment = env;
scene.add(new T.HemisphereLight(0xffe8e2, 0x564c81, 1.8));
const light = new T.DirectionalLight(0xffeada, 3);
light.position.set(3, 4, 6);
scene.add(light);
const sculpture = new T.Group();
scene.add(sculpture);
// 每条闭合带沿周期曲线采样，两侧顶点构成可扭转的连续表面。
function ribbon(phase, radius, width, color) {
  const vertices = [],
    indices = [];
  const count = 200;
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * Math.PI * 2,
      twist = t * 2 + phase;
    for (const side of [-1, 1]) {
      const r =
        radius +
        0.35 * Math.sin(3 * t + phase) +
        side * width * Math.cos(twist);
      vertices.push(
        r * Math.cos(t),
        r * Math.sin(t) * 0.92,
        0.72 * Math.sin(2 * t + phase) + side * width * Math.sin(twist),
      );
    }
    if (i < count) {
      const a = 2 * i;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh = new T.Mesh(
    g,
    new T.MeshPhysicalMaterial({
      color,
      metalness: 0.88,
      roughness: 0.22,
      clearcoat: 1,
      side: T.DoubleSide,
    }),
  );
  sculpture.add(mesh);
  return mesh;
}
ribbon(0.3, 1.5, 0.31, 0xf0ac8c);
const second = ribbon(2, 1.34, 0.27, 0xb4acf9);
second.rotation.y = 0.85;
const third = ribbon(4, 1.2, 0.2, 0xf9db9b);
third.rotation.x = 0.78;
const menu = document.querySelector("#menu"),
  index = document.querySelector("#index");
function setMenu(open) {
  index.hidden = !open;
  menu.textContent = open ? "Close" : "Menu";
  menu.setAttribute("aria-expanded", String(open));
}
menu.onclick = () => setMenu(index.hidden);
index.addEventListener("click", (e) => {
  if (e.target.closest("a")) setMenu(false);
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape") setMenu(false);
});
let px = 0,
  py = 0,
  mx = 0,
  my = 0,
  scroll = 0;
addEventListener("pointermove", (e) => {
  px = e.clientX / innerWidth - 0.5;
  py = e.clientY / innerHeight - 0.5;
});
// 原站实测单次滚轮 80、240、750 px 分别移动约 80、200、200 px。
addEventListener(
  "wheel",
  (event) => {
    if (!index.hidden || event.ctrlKey || !event.cancelable || !event.deltaY)
      return;
    const factor =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    const delta = T.MathUtils.clamp(event.deltaY * factor, -200, 200);
    event.preventDefault();
    window.scrollBy({ top: delta, behavior: "instant" });
  },
  { passive: false },
);
// 在画布上拖动时按手指实际行程滚动；停指抬起结束拖动，快速释放保留惯性。
const canvas = renderer.domElement;
let drag = null,
  coast = 0;
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "touch" || !e.isPrimary) return;
  coast = 0;
  drag = { y: e.clientY, time: e.timeStamp, velocity: 0 };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (!drag || !e.isPrimary) return;
  const dy = drag.y - e.clientY,
    dt = e.timeStamp - drag.time;
  if (dt > 0) drag.velocity = T.MathUtils.clamp(dy / dt, -3, 3);
  window.scrollBy({ top: dy, behavior: "instant" });
  drag.y = e.clientY;
  drag.time = e.timeStamp;
});
canvas.addEventListener("pointerup", (e) => {
  if (drag && e.timeStamp - drag.time < 75) coast = drag.velocity * 16;
  drag = null;
});
canvas.addEventListener("pointercancel", () => {
  drag = null;
  coast = 0;
});
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
resize();
addEventListener("resize", resize);
renderer.setAnimationLoop((now) => {
  if (Math.abs(coast) > 0.5) {
    window.scrollBy({ top: coast, behavior: "instant" });
    coast *= 0.91;
  }
  const narrow = innerWidth < 650,
    t = now * 0.00019;
  mx += (px - mx) * 0.1;
  my += (py - my) * 0.1;
  scroll += (scrollY / innerHeight - scroll) * 0.12;
  sculpture.rotation.set(
    0.22 + my * 0.55 + scroll * 0.42,
    t + mx * 0.8 + scroll * 1.9,
    0.45 + scroll * 0.38,
  );
  const size = narrow ? 0.67 : 1.12;
  sculpture.scale.setScalar(size);
  sculpture.position.set(
    narrow ? 0.1 : Math.min(2, camera.aspect),
    narrow ? -0.82 : 0.05,
    0.1 * Math.sin(t),
  );
  renderer.render(scene, camera);
});
