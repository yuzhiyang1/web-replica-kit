// 从浏览器 GPU 接口读回实际使用的程序、网格绘制和材质 uniform。轨道误差用投影公式独立计算。
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = path.resolve(process.argv[2]);
function gpuProbe() {
  const samples = new WeakMap(),
    programs = new WeakMap();
  const proto = WebGL2RenderingContext.prototype;
  const physical = [
    "roughness",
    "metalness",
    "transmission",
    "thickness",
    "ior",
    "clearcoat",
    "clearcoatRoughness",
    "dispersion",
    "iridescence",
    "iridescenceIOR",
    "attenuationDistance",
    "opacity",
    "envMapIntensity",
  ];
  for (const key of ["drawElements", "drawArrays"]) {
    const draw = proto[key];
    proto[key] = function (...args) {
      const result = draw.apply(this, args);
      if (!this.canvas.closest?.("main section")) return result;
      const program = this.getParameter(this.CURRENT_PROGRAM);
      if (!program) return result;
      let state = samples.get(this.canvas);
      if (!state) {
        state = { draws: 0, programs: new Set(), matrix: null };
        samples.set(this.canvas, state);
      }
      state.draws++;
      if (!programs.has(program)) {
        const get = (name) => this.getUniformLocation(program, name);
        programs.set(program, {
          shaders: this.getAttachedShaders(program).map((s) =>
            this.getShaderSource(s),
          ),
          uniforms: Object.fromEntries(
            physical.map((n) => [n, get(n)]).filter((x) => x[1] !== null),
          ),
          model: get("modelMatrix"),
          counts: new Set(),
        });
      }
      const p = programs.get(program);
      p.counts.add(key + ":" + args[key === "drawElements" ? 1 : 2]);
      state.programs.add(p);
      if (p.uniforms.transmission && p.model) {
        p.values = Object.fromEntries(
          Object.entries(p.uniforms).map(([name, loc]) => [
            name,
            this.getUniform(program, loc),
          ]),
        );
        state.matrix = Array.from(this.getUniform(program, p.model));
      }
      return result;
    };
  }
  window.galaxyProbe = (canvas) => {
    const s = samples.get(canvas);
    return (
      s && {
        draws: s.draws,
        matrix: s.matrix,
        programs: [...s.programs].map((p) => ({
          counts: [...p.counts].sort(),
          shaders: p.shaders,
          values: p.values,
        })),
      }
    );
  };
}
async function read(page, url) {
  await page.bringToFront();
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const stage = page.locator("main section canvas").first(),
    mark = stage.locator("xpath=following-sibling::*[1]");
  await page.mouse.move(0, 0);
  await page.waitForTimeout(2700);
  const orbit = await stage.evaluate(async (canvas) => {
    const group = canvas.parentElement,
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    const coords = () =>
      [...group.children]
        .slice(3)
        .map((el, i) => {
          if (Number(getComputedStyle(el).opacity) < 0.5) return null;
          const b = el.getBoundingClientRect(),
            g = group.getBoundingClientRect();
          return { i, x: b.x + b.width / 2 - g.x, y: b.y + b.height / 2 - g.y };
        })
        .filter(Boolean);
    const frames = [];
    for (let i = 0; i < 14; i++) {
      frames.push({ t: performance.now(), nodes: coords() });
      await new Promise((r) => setTimeout(r, 110));
    }
    return { w, h, frames };
  });
  await mark.hover({ force: true });
  await mark.click({ force: true });
  const mesh = mark.locator("canvas");
  await mesh.waitFor({ timeout: 35000 });
  await page.waitForTimeout(650);
  const box = await mark.boundingBox(),
    cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  const sample = () =>
    mesh.evaluate((el) => {
      const s = window.galaxyProbe(el);
      return { draws: s?.draws, matrix: s?.matrix };
    });
  const before = await sample();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 65, cy + 25, { steps: 8 });
  await page.waitForTimeout(150);
  const drag = await sample();
  await page.mouse.up();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(1000);
  const release = await sample();
  const gpu = await mesh.evaluate((el) => ({
    engine: el.dataset.engine,
    size: [el.width, el.height],
    programs: window.galaxyProbe(el)?.programs,
  }));
  gpu.programs = (gpu.programs || [])
    .map((p) => ({
      ...p,
      shaders: p.shaders
        .map((source) =>
          crypto.createHash("sha256").update(source).digest("hex"),
        )
        .sort(),
    }))
    .sort((a, b) => a.shaders.join().localeCompare(b.shaders.join()));
  return { orbit, gpu, before, drag, release };
}
function trajectory({ w, h, frames }) {
  const tilt = w >= 1024 ? 1.27 : 1,
    zoom = w >= 1024 ? 1.66 : 1.9;
  const radius =
    w >= 1024 ? Math.min(0.34 * w, 0.9 * h) : Math.min(0.56 * w, 0.8 * h);
  const radii = [0.32, 0.55, 0.75, 0.92, 1.08, 1.24],
    errors = [],
    rates = [];
  // 每条曲线独立做弧长表，比较可见节点是否贴合透视轨道及其前进速率。
  const curves = radii.map((r) => {
    let len = 0;
    const points = [];
    for (let k = 0; k <= 2048; k++) {
      const a = (k * Math.PI) / 1024,
        y = r * Math.sin(a),
        p = 2.6 / (2.6 + y * Math.sin(tilt));
      const x =
          (w >= 1024 ? 0.68 : 0.5) * w + r * Math.cos(a) * p * radius * zoom,
        py = 0.5 * h + y * Math.cos(tilt) * p * radius * zoom;
      if (k) len += Math.hypot(x - points[k - 1].x, py - points[k - 1].y);
      points.push({ x, y: py, l: len });
    }
    return { points, len };
  });
  const history = new Map();
  for (const frame of frames)
    for (const node of frame.nodes) {
      let best = Infinity,
        arc,
        ring;
      for (const [i, curve] of curves.entries())
        for (const p of curve.points) {
          const err = (node.x - p.x) ** 2 + (node.y - p.y) ** 2;
          if (err < best) {
            best = err;
            arc = p.l / curve.len;
            ring = i;
          }
        }
      errors.push(Math.sqrt(best));
      const rows = history.get(node.i) || [];
      rows.push({ arc, ring, t: frame.t });
      history.set(node.i, rows);
    }
  for (const rows of history.values()) {
    const a = rows[0],
      b = rows.at(-1);
    if (b.t - a.t < 900 || a.ring !== b.ring) continue;
    let phase = b.arc - a.arc;
    phase -= Math.round(phase);
    rates.push((phase * 2 * Math.PI * 1000) / (b.t - a.t));
  }
  const percentile = (arr, k) =>
    arr.sort((a, b) => a - b)[Math.floor(arr.length * k)];
  return {
    startPhase: Object.fromEntries(
      [...history]
        .filter(([, rows]) => rows[0].t === frames[0].t)
        .map(([id, rows]) => [id, { ring: rows[0].ring, arc: rows[0].arc }]),
    ),
    nodes: history.size,
    samples: errors.length,
    p95ErrorPx: percentile(errors, 0.95),
    medianRadiansPerSecond: percentile(rates, 0.5),
  };
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  try {
    const result = { browser: browser.version(), viewport: [1440, 900] };
    for (const [name, url] of [
      ["original", "https://openrouter.ai/"],
      ["local", process.env.REPLICA_ORIGIN || "http://127.0.0.1:8788/"],
    ]) {
      const p = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
      });
      await p.addInitScript(gpuProbe);
      const measurement = await read(p, url);
      result[name] = {
        ...measurement,
        trajectory: trajectory(measurement.orbit),
      };
      await p.close();
    }
    const a = result.original,
      b = result.local;
    const stable = (v) => JSON.stringify(v);
    // 冷启动相位取决于加载时间。对齐一个全场公共相位后，再比较每个同序厂商的弧长。
    const phaseDeltas = [];
    for (const [id, reference] of Object.entries(a.trajectory.startPhase)) {
      const replica = b.trajectory.startPhase[id];
      if (!replica) continue;
      if (reference.ring !== replica.ring) {
        phaseDeltas.push(0.5);
        continue;
      }
      const delta = replica.arc - reference.arc;
      phaseDeltas.push(delta - Math.round(delta));
    }
    phaseDeltas.sort((x, y) => x - y);
    const phase = phaseDeltas[Math.floor(phaseDeltas.length / 2)];
    result.phaseComparison = {
      matched: phaseDeltas.length,
      globalOffsetTurns: phase,
      maxResidualTurns: Math.max(
        ...phaseDeltas.map((x) => Math.abs(x - phase)),
      ),
    };
    result.checks = {
      relativePhase:
        phaseDeltas.length >= 10 &&
        result.phaseComparison.maxResidualTurns < 0.003,
      shaders:
        a.gpu.programs.length > 0 &&
        stable(a.gpu.programs.map((p) => p.shaders)) ===
          stable(b.gpu.programs.map((p) => p.shaders)),
      material:
        a.gpu.programs.some((p) => p.values?.transmission === 1) &&
        stable(a.gpu.programs.map((p) => p.values)) ===
          stable(b.gpu.programs.map((p) => p.values)),
      meshes:
        stable(a.gpu.programs.map((p) => p.counts)) ===
        stable(b.gpu.programs.map((p) => p.counts)),
      movement: [a, b].every(
        (v) =>
          v.before.draws < v.drag.draws &&
          v.drag.draws < v.release.draws &&
          v.before.matrix &&
          stable(v.before.matrix) !== stable(v.drag.matrix) &&
          stable(v.drag.matrix) !== stable(v.release.matrix),
      ),
      orbits:
        [a, b].every(
          (v) =>
            v.trajectory.nodes >= 10 &&
            v.trajectory.p95ErrorPx <= 2 &&
            v.trajectory.medianRadiansPerSecond > 0,
        ) &&
        Math.abs(
          a.trajectory.medianRadiansPerSecond -
            b.trajectory.medianRadiansPerSecond,
        ) < 0.003,
    };
    // 首次运行 GPU 验收时，整站 HTML 报告可能还未生成。
    fs.mkdirSync(path.join(root, "site", "_review"), {recursive: true});
    fs.writeFileSync(
      path.join(root, "site", "_review", "galaxy-runtime.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(
      result.checks,
      a.trajectory,
      b.trajectory,
      a.gpu.programs.map((p) => [p.counts, p.values]),
    );
    if (!Object.values(result.checks).every(Boolean)) process.exitCode = 2;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
