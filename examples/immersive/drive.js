import * as T from "./vendor/three.module.js";
const canvas = document.querySelector("#world");
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(40, 1, 0.1, 220);
scene.background = new T.Color(0x242746);
scene.fog = new T.FogExp2(0x32325c, 0.024);
scene.add(new T.HemisphereLight(0xbcb7ff, 0x59476e, 1.15));
const sun = new T.DirectionalLight(0x9da6ff, 1.65);
sun.position.set(-18, 24, -10);
// 月光负责大轮廓；场站灯独立照亮附近的路面和车身。
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, far: 85 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.normalBias = 0.035;
scene.add(sun);
// 车、测量站及山体全部由此样例的程序几何构成。
const mat = (color) =>
  new T.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true });
function shape(parent, geometry, material, x, y, z) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function box(parent, x, y, z, w, h, d, material) {
  return shape(parent, new T.BoxGeometry(w, h, d), material, x, y, z);
}
const sand = mat(0x504a63),
  salt = mat(0x958aaa),
  stone = mat(0x666783),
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
// 耐盐草沿不规则的湿地成簇生长。用实例合批，手机端也只需一次草叶绘制。
const beds = [[-4.5, 3.7, 2.8], [4.8, 5.4, 2.2], [6.2, -3, 2.9],
  [-6.8, -5, 3.1], [1.9, -9, 2.8], [-9, 8.8, 3.4], [9, 12, 3]];
const reedGeo = new T.ConeGeometry(1, 1, 3);
reedGeo.translate(0, 0.5, 0);
const reeds = new T.InstancedMesh(reedGeo, mat(0xffffff), beds.length * 160);
const pose = new T.Object3D();
const colors = [0x457f7e, 0x657e87, 0x4e6571, 0x797489].map(value => new T.Color(value));
let blade = 0;
for (const [cx, cz, radius] of beds) {
  const bank = shape(scene, new T.IcosahedronGeometry(1, 1), mat(0x4e6367), cx, -0.13, cz);
  bank.scale.set(radius, 0.43, radius * 0.72);
  for (let i = 0; i < 160; i++) {
    const a = random() * Math.PI * 2, r = Math.sqrt(random());
    pose.position.set(cx + Math.cos(a) * radius * r, 0.08 + 0.2 * (1 - r),
      cz + Math.sin(a) * radius * r * 0.72);
    pose.rotation.set(-0.28 + random() * 0.2, a, 0.05 + random() * 0.33);
    pose.scale.set(0.07 + random() * 0.09, 0.32 + random() * 0.65, 0.1);
    pose.updateMatrix();
    reeds.setMatrixAt(blade, pose.matrix);
    reeds.setColorAt(blade++, colors[i % colors.length]);
  }
}
reeds.receiveShadow = true;
scene.add(reeds);

// 半球测量舱、分段观测窗和屋顶狭缝构成独立的场站地标。
const hull = mat(0x7b899b), seam = mat(0x354461);
const amber = new T.MeshBasicMaterial({ color: 0xffbc70 });
function observatory(x, z, size) {
  const pod = new T.Group();
  pod.position.set(x, 0.06, z);
  pod.scale.setScalar(size);
  scene.add(pod);
  shape(pod, new T.CylinderGeometry(2.2, 2.42, 0.4, 12), seam, 0, 0.2, 0);
  shape(pod, new T.CylinderGeometry(2, 2, 1.22, 12), hull, 0, 0.98, 0);
  shape(pod, new T.SphereGeometry(2.08, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hull, 0, 1.58, 0);
  const slot = shape(pod, new T.TorusGeometry(2.09, 0.1, 5, 28, Math.PI), seam, 0, 1.58, 0);
  slot.rotation.y = 0.55;
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) * Math.PI / 6;
    const window = box(pod, Math.sin(a) * 1.96, 1.1, Math.cos(a) * 1.96, 0.67, 0.25, 0.06, amber);
    window.rotation.y = a;
  }
}
observatory(-5.5, -3.2, 1);
observatory(1.2, -13, 1.3);

// 光晕由径向衰减纹理生成；实际点光源负责近处的暖色照明。
const glowTile = document.createElement("canvas");
glowTile.width = glowTile.height = 64;
const brush = glowTile.getContext("2d");
const glow = brush.createRadialGradient(32, 32, 0, 32, 32, 32);
glow.addColorStop(0, "rgba(255,195,108,.85)");
glow.addColorStop(0.22, "rgba(255,156,74,.45)");
glow.addColorStop(1, "rgba(255,147,64,0)");
brush.fillStyle = glow;
brush.fillRect(0, 0, 64, 64);
const halo = new T.SpriteMaterial({map: new T.CanvasTexture(glowTile), transparent: true,
  blending: T.AdditiveBlending, depthWrite: false});
for (const [x, z] of [[-2.8, -1.7], [3.4, 1.5], [2.7, -7], [-7, 5]]) {
  box(scene, x, 0.46, z, 0.27, 0.86, 0.27, seam);
  box(scene, x, 0.98, z, 0.24, 0.2, 0.24, amber);
  const sprite = new T.Sprite(halo);
  sprite.position.set(x, 1, z);
  sprite.scale.setScalar(1.4);
  scene.add(sprite);
  const light = new T.PointLight(0xff994f, 15, 6);
  light.position.set(x, 1.1, z);
  scene.add(light);
}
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
// 六轮测绘车使用低底盘、样品箱和旋转扫描头，近景也能辨认车辆用途。
box(rover, 0, 0.61, 0, 1.48, 0.48, 2.7, hull);
box(rover, 0, 0.97, -0.62, 1.28, 0.32, 1.02, blue);
box(rover, 0, 0.99, 0.68, 1.18, 0.36, 0.84, orange);
for (const x of [-0.41, 0.41]) box(rover, x, 1.18, 0.68, 0.08, 0.04, 0.84, seam);
shape(rover, new T.CylinderGeometry(0.06, 0.1, 0.78, 8), ivory, 0, 1.4, -0.13);
const scanner = box(rover, 0, 1.8, -0.13, 0.55, 0.2, 0.28, amber);
box(rover, 0, 0.72, -1.36, 1.12, 0.11, 0.05, amber);
for (const x of [-0.76, 0.76])
  for (const z of [-0.96, 0, 0.96]) {
    const wheel = shape(
      rover,
      new T.CylinderGeometry(0.43, 0.43, 0.36, 16),
      blue,
      x,
      0.43,
      z,
    );
    wheel.rotation.z = Math.PI / 2;
    const hub = shape(rover, new T.CylinderGeometry(0.21, 0.21, 0.05, 8),
      hull, x + Math.sign(x) * 0.18, 0.43, z);
    hub.rotation.z = Math.PI / 2;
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
shadow.castShadow = false;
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
  camera.position.set(rover.position.x + 7.6, 10.2, rover.position.z + 10.8);
  camera.lookAt(rover.position.x, 0, rover.position.z - 0.8);
  scanner.rotation.y += dt * 1.4;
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
