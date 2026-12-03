import * as T from "./vendor/three.module.js";
const canvas = document.querySelector("#world");
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(40, 1, 0.1, 220);
scene.background = new T.Color(0xa6c8c9);
scene.fog = new T.FogExp2(0xb4cbca, 0.013);
scene.add(new T.HemisphereLight(0xfff6d7, 0x507784, 2.3));
const sun = new T.DirectionalLight(0xffe4c1, 2.4);
sun.position.set(-12, 20, -10);
scene.add(sun);
// 车、测量站及山体全部由此样例的程序几何构成。
const mat = (color) =>
  new T.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true });
function shape(parent, geometry, material, x, y, z) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
function box(parent, x, y, z, w, h, d, material) {
  return shape(parent, new T.BoxGeometry(w, h, d), material, x, y, z);
}
const sand = mat(0xcead83),
  salt = mat(0xe4d6bc),
  stone = mat(0x858e89),
  blue = mat(0x264550),
  orange = mat(0xe05d30),
  ivory = mat(0xffdb99);
box(scene, 0, -0.28, 0, 250, 0.5, 250, sand);
const playa = shape(
  scene,
  new T.CylinderGeometry(26, 26, 0.08, 60),
  salt,
  0,
  0,
  0,
);
playa.scale.z = 0.82;
// 盐壳纹理和车辙在本地生成；固定种子使不同验收运行看到相同地貌。
const tile = document.createElement("canvas");
tile.width = tile.height = 512;
const ink = tile.getContext("2d");
let seed = 831;
const random = () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
};
ink.fillStyle = "#e0d4ba";
ink.fillRect(0, 0, 512, 512);
for (let i = 0; i < 7000; i++) {
  ink.fillStyle = random() > 0.5 ? "#98877730" : "#fffae066";
  ink.fillRect(random() * 512, random() * 512, random() * 3 + 1, 1);
}
const edge = (x, y) => [
  x * 32 + 7 * Math.sin(x * 2.7 + y * 3.1),
  y * 30 + 6 * Math.cos(x * 4.1 - y * 0.8),
];
ink.strokeStyle = "#998b765c";
ink.lineWidth = 0.85;
for (let y = -1; y < 19; y++)
  for (let x = -1; x < 18; x++) {
    const a = edge(x, y);
    ink.beginPath();
    ink.moveTo(...edge(x + 1, y));
    ink.lineTo(...a);
    ink.lineTo(...edge(x, y + 1));
    ink.stroke();
  }
const texture = new T.CanvasTexture(tile);
texture.wrapS = texture.wrapT = T.RepeatWrapping;
texture.repeat.set(5, 5);
texture.colorSpace = T.SRGBColorSpace;
salt.map = texture;
for (let i = 0; i < 33; i++) {
  const a = i * 2.4,
    r = 50 + 12 * Math.sin(4 * i);
  const hill = shape(
    scene,
    new T.ConeGeometry(10 + (i % 4) * 2, 8 + (i % 7) * 2, 5),
    stone,
    Math.cos(a) * r,
    2,
    Math.sin(a) * r,
  );
  hill.rotation.y = a;
  hill.scale.x = 1.8;
}
const stations = [
  [-14, -9, "Solar array"],
  [13, -14, "Wind mast"],
  [18, 8, "Deep receiver"],
];
for (const [x, z] of stations) {
  box(scene, x, 0.2, z, 6, 0.4, 5, stone);
  for (let i = -1; i <= 1; i++) {
    box(scene, x + i * 1.6, 1, z, 0.16, 1.8, 0.18, blue);
    const panel = box(scene, x + i * 1.6, 2, z, 1.45, 0.13, 2.4, blue);
    panel.rotation.x = -0.36;
  }
  const marker = shape(
    scene,
    new T.CylinderGeometry(0.12, 0.12, 4),
    orange,
    x + 3,
    2,
    z,
  );
  shape(
    scene,
    new T.SphereGeometry(0.28, 10, 8),
    ivory,
    marker.position.x,
    4,
    z,
  );
}
// 三处仪器具有不同轮廓，行驶时可把它们当作方向参照。
const tower = new T.Group();
tower.position.set(13, 0, -14);
scene.add(tower);
shape(tower, new T.CylinderGeometry(0.17, 0.38, 9, 10), ivory, 0, 4.5, 0);
const rotor = new T.Group();
rotor.position.set(0, 8.7, 0.23);
tower.add(rotor);
for (let i = 0; i < 3; i++) {
  const arm = new T.Group();
  arm.rotation.z = (i * Math.PI * 2) / 3;
  rotor.add(arm);
  box(arm, 0, 1.75, 0, 0.26, 3.5, 0.1, ivory);
}
const dish = shape(
  scene,
  new T.SphereGeometry(2.5, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.36),
  ivory,
  18,
  3.1,
  8,
);
dish.material = new T.MeshStandardMaterial({
  color: 0xb5c7ba,
  side: T.DoubleSide,
  metalness: 0.4,
  roughness: 0.4,
});
dish.rotation.z = 2.32;
for (let i = 0; i < 12; i++) {
  const x = -2 - i,
    z = -1 - i * 0.58;
  for (const dx of [-0.75, 0.75])
    box(scene, x + dx, 0.051, z, 0.16, 0.012, 0.55, stone);
}
for (let i = 0; i < 46; i++) {
  const a = i * 0.83,
    r = 18 + (i % 11);
  const rock = shape(
    scene,
    new T.DodecahedronGeometry(0.35 + (i % 4) * 0.17),
    stone,
    Math.cos(a) * r,
    0.08,
    Math.sin(a) * r,
  );
  rock.scale.set(2, 0.68, 1);
}
const rover = new T.Group();
scene.add(rover);
box(rover, 0, 0.66, 0, 1.55, 0.55, 2.65, orange);
box(rover, 0, 1.13, -0.2, 1.28, 0.65, 1.15, blue);
box(rover, 0, 1.5, -0.2, 1.45, 0.12, 1.32, ivory);
for (const x of [-0.76, 0.76])
  for (const z of [-0.87, 0.87]) {
    const wheel = shape(
      rover,
      new T.CylinderGeometry(0.43, 0.43, 0.36, 16),
      blue,
      x,
      0.43,
      z,
    );
    wheel.rotation.z = Math.PI / 2;
    box(rover, x * 0.69, 0.78, -1.34, 0.32, 0.17, 0.05, ivory);
  }
const shadow = shape(
  scene,
  new T.CircleGeometry(1.6, 36),
  new T.MeshBasicMaterial({
    color: 0x604f44,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
  }),
  0,
  0.052,
  0,
);
shadow.rotation.x = -Math.PI / 2;
const keys = new Set();
let speed = 0,
  vertical = 0,
  altitude = 0,
  stick = null,
  turn = 0,
  throttle = 0;
function reset() {
  rover.position.set(0, 0.05, 0);
  rover.rotation.y = 0;
  speed = vertical = altitude = 0;
}
reset();
const map = document.querySelector("#map"),
  toggle = document.querySelector("#map-toggle");
function openMap() {
  map.hidden = !map.hidden;
  toggle.setAttribute("aria-expanded", String(!map.hidden));
}
toggle.onclick = openMap;
document.querySelector("#reset").onclick = reset;
addEventListener("keydown", (e) => {
  if (
    ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(
      e.code,
    )
  )
    e.preventDefault();
  keys.add(e.code);
  if (!e.repeat && e.code === "KeyM") openMap();
  if (!e.repeat && e.code === "KeyR") reset();
  if (e.code === "Space" && altitude === 0) vertical = 5;
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => {
  keys.clear();
  turn = throttle = 0;
});
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  stick = [e.clientX, e.clientY];
};
canvas.onpointermove = (e) => {
  if (stick) {
    turn = T.MathUtils.clamp((stick[0] - e.clientX) / 65, -1, 1);
    throttle = T.MathUtils.clamp((stick[1] - e.clientY) / 65, -1, 1);
  }
};
canvas.onlostpointercapture = () => {
  stick = null;
  turn = throttle = 0;
};
const ctx = document.querySelector("#chart").getContext("2d");
function drawMap() {
  ctx.fillStyle = "#263e42";
  ctx.fillRect(0, 0, 300, 220);
  for (const [x, z] of stations) {
    ctx.fillStyle = "#e8c597";
    ctx.fillRect(150 + x * 3 - 3, 110 + z * 3 - 3, 6, 6);
  }
  ctx.fillStyle = "#ff7648";
  ctx.beginPath();
  ctx.arc(
    150 + rover.position.x * 3,
    110 + rover.position.z * 3,
    4,
    0,
    Math.PI * 2,
  );
  ctx.fill();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
resize();
addEventListener("resize", resize);
let previous = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - previous) / 1000, 0.05);
  previous = now;
  const gas =
    Number(keys.has("ArrowUp") || keys.has("KeyW")) -
    Number(keys.has("ArrowDown") || keys.has("KeyS")) +
    throttle;
  speed = T.MathUtils.damp(speed, gas * 12, gas ? 2 : 4, dt);
  const steer =
    Number(keys.has("ArrowLeft") || keys.has("KeyA")) -
    Number(keys.has("ArrowRight") || keys.has("KeyD")) +
    turn;
  rover.rotation.y += steer * 1.9 * dt;
  rover.position.x = T.MathUtils.clamp(
    rover.position.x - Math.sin(rover.rotation.y) * speed * dt,
    -32,
    32,
  );
  rover.position.z = T.MathUtils.clamp(
    rover.position.z - Math.cos(rover.rotation.y) * speed * dt,
    -32,
    32,
  );
  altitude = Math.max(0, altitude + vertical * dt);
  vertical = altitude > 0 ? vertical - 10 * dt : 0;
  rover.position.y = 0.05 + altitude;
  shadow.position.set(rover.position.x, 0.052, rover.position.z);
  camera.position.set(rover.position.x + 10, 10, rover.position.z + 14);
  camera.lookAt(rover.position.x, 0, rover.position.z - 2);
  const near = stations.find(
    ([x, z]) => Math.hypot(x - rover.position.x, z - rover.position.z) < 6,
  );
  const label =
    near?.[2] ||
    (Math.hypot(rover.position.x, rover.position.z) < 3
      ? "Departure deck"
      : "Salt flats");
  const loc = document.querySelector("#location");
  if (loc.textContent !== label) loc.textContent = label;
  // 地图和验收读取同一辆车的世界坐标，画面变化本身不足以证明车辆移动。
  ctx.canvas.dataset.position = JSON.stringify([
    rover.position.x,
    rover.position.z,
  ]);
  rotor.rotation.z += dt * 0.65;
  if (!map.hidden) drawMap();
  renderer.render(scene, camera);
});
