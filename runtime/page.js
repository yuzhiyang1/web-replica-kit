// 复刻站只使用本地采集素材。画布底图和徽标均来自本轮采集。
for (const canvas of document.querySelectorAll("canvas[data-bitmap]")) {
  if (
    document.querySelector('script[src="/_galaxy/scene.js"]') &&
    canvas.closest("main section [role=img]")
  )
    continue;
  const image = new Image();
  image.onload = () =>
    canvas
      .getContext("2d")
      ?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.src = canvas.dataset.bitmap;
}
document.addEventListener("submit", (e) => e.preventDefault());
// 采样时在视口外等待入场的内容，需要在实际滚动进入视口时解除透明和纵向偏移。
const reveals = new Set();
if (!window.calibratingLayout)
  for (const el of document.querySelectorAll("[data-reveal-offset]")) {
    el.style.opacity = "0";
    el.style.transform =
      "translateY(" + Number(el.dataset.revealOffset) + "px)";
    reveals.add(el);
  }
for (const heading of document.querySelectorAll("main h1,main h2,main h3")) {
  for (let el = heading; el && el !== document.body; el = el.parentElement) {
    const s = getComputedStyle(el);
    if (s.opacity !== "0" || s.transform === "none") continue;
    const m = new DOMMatrix(s.transform);
    if (m.a === 1 && m.d === 1 && m.e === 0 && m.f > 0 && m.f <= 40)
      reveals.add(el);
  }
}
function reveal(el) {
  el.style.opacity = "1";
  el.style.transform = "translateY(0)";
}
const revealObserver = new IntersectionObserver(
  (entries) => {
    for (const e of entries)
      if (e.isIntersecting) {
        reveal(e.target);
        revealObserver.unobserve(e.target);
      }
  },
  { threshold: 0.05 },
);
for (const el of window.calibratingLayout ? [] : reveals) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) reveal(el);
  else {
    el.style.transition = "opacity .45s ease,transform .45s ease";
    revealObserver.observe(el);
  }
}
for (const link of document.querySelectorAll("a[href]"))
  if (link.origin !== location.origin) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

// 用采集到的透明徽标生成浅浮雕网格；深度、光照与鼠标响应由本地着色器独立计算。
function activateMark(image, host) {
  if (
    host.querySelector("[data-renderer]") ||
    !image.complete ||
    !image.naturalWidth
  )
    return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(
    768,
    Math.ceil(host.clientWidth * devicePixelRatio),
  );
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: false,
  });
  if (!gl) return;
  const vertex =
    "precision mediump float;attribute vec2 pos;varying vec2 uv;uniform vec2 tilt;void main(){uv=pos*.5+.5;float depth=.11*(1.-min(dot(pos,pos),1.));float x=pos.x*cos(tilt.x)+depth*sin(tilt.x);float z=-pos.x*sin(tilt.x)+depth*cos(tilt.x);float y=pos.y*cos(tilt.y)-z*sin(tilt.y);gl_Position=vec4(x,y,z*.1,1.-z*.16);}";
  const frag =
    "precision mediump float;varying vec2 uv;uniform sampler2D logo;uniform vec2 tilt;void main(){vec2 p=vec2(uv.x,1.-uv.y);vec4 c=texture2D(logo,p);float edge=texture2D(logo,p+vec2(.003,0.)).a-texture2D(logo,p-vec2(.003,0.)).a;float light=.96+.11*tilt.x*(uv.x-.5)+edge*.20;gl_FragColor=vec4(c.rgb*light,c.a);}";
  function compile(type, src) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const points = [];
  const side = 32;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++)
      for (const [i, j] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [0, 1],
        [1, 0],
        [1, 1],
      ])
        points.push((2 * (x + i)) / side - 1, (2 * (y + j)) / side - 1);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  const attr = gl.getAttribLocation(program, "pos");
  gl.enableVertexAttribArray(attr);
  gl.vertexAttribPointer(attr, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  const u = gl.getUniformLocation(program, "tilt");
  canvas.dataset.renderer = "local-relief-webgl";
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  host.append(canvas);
  image.style.visibility = "hidden";
  let tx = 0,
    ty = 0,
    rx = 0,
    ry = 0;
  host.closest("section")?.addEventListener("pointermove", (e) => {
    const r = host.getBoundingClientRect();
    tx = Math.max(-1, Math.min(1, ((e.clientX - r.x) / r.width) * 2 - 1));
    ty = Math.max(-1, Math.min(1, ((e.clientY - r.y) / r.height) * 2 - 1));
  });
  function render(t) {
    if (!document.hidden && host.getBoundingClientRect().bottom > 0) {
      rx += (tx * 0.36 + Math.sin(t * 0.00038) * 0.11 - rx) * 0.08;
      ry += (-ty * 0.24 - ry) * 0.08;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(u, rx, ry);
      gl.drawArrays(gl.TRIANGLES, 0, points.length / 2);
    }
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}
if (
  location.pathname === "/" &&
  !document.querySelector('script[src="/_galaxy/scene.js"]') &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches
) {
  const field = document.querySelector("main section canvas"),
    host = field?.nextElementSibling,
    image = host?.querySelector("img");
  if (image) {
    host.style.opacity = 1;
    const section = field.closest("section");
    for (const type of ["pointermove", "pointerdown"])
      section.addEventListener(type, (e) => {
        const r = host.getBoundingClientRect();
        if (
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom
        )
          activateMark(image, host);
      });
    const group = field.parentElement,
      origin = [
        host.offsetWidth / 2 + host.getBoundingClientRect().left,
        host.offsetHeight / 2 +
          host.getBoundingClientRect().top -
          section.getBoundingClientRect().top,
      ];
    const badges = [...group.children]
      .slice(3)
      .filter((el) => Number(getComputedStyle(el).opacity) > 0)
      .map((el, i) => {
        const m = new DOMMatrix(getComputedStyle(el).transform);
        return {
          el,
          x: m.e - origin[0],
          y: m.f - origin[1],
          speed: (i % 2 ? 1 : -1) * (0.008 + (i % 7) * 0.001),
        };
      });
    const start = performance.now();
    function orbit(now) {
      if (!document.hidden && section.getBoundingClientRect().bottom > 0) {
        const t = (now - start) / 1000;
        for (const b of badges) {
          const angle = t * b.speed;
          const x =
              origin[0] + b.x * Math.cos(angle) - b.y * 3.5 * Math.sin(angle),
            y =
              origin[1] + b.y * Math.cos(angle) + (b.x / 3.5) * Math.sin(angle);
          b.el.style.transform =
            "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px)";
        }
      }
      requestAnimationFrame(orbit);
    }
    requestAnimationFrame(orbit);
  }
}
// 已采集的本地一级页面可通过导航和搜索进入；聊天、登录、支付及后台业务未连接。
const navSearch = [
  ...document.querySelectorAll("header button,nav button"),
].find((b) => /search/i.test(b.textContent));
function openSearch() {
  if (document.querySelector("dialog[data-local-search]")) return;
  const dlg = document.createElement("dialog");
  dlg.dataset.localSearch = "";
  dlg.style.cssText =
    "color:#f5f5f6;background:#101417;border:1px solid #444;border-radius:12px;padding:20px;width:min(520px,85vw);max-height:65vh;color-scheme:dark";
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = "Search pages";
  input.style.cssText =
    "width:100%;padding:10px;color:inherit;background:#202528;border:0";
  const list = document.createElement("div"),
    links = [
      ...new Map(
        [...document.querySelectorAll("header a,footer a,nav a")]
          .filter((a) => a.origin === location.origin && a.textContent.trim())
          .map((a) => [a.pathname, a]),
      ).values(),
    ];
  function filter() {
    list.replaceChildren();
    for (const a of links.filter((a) =>
      a.textContent.toLowerCase().includes(input.value.toLowerCase()),
    )) {
      const item = document.createElement("a");
      item.href = a.href;
      item.textContent = a.textContent.trim();
      item.style.cssText = "display:block;color:inherit;padding:8px";
      list.append(item);
    }
  }
  input.oninput = filter;
  dlg.append(input, list);
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  filter();
  dlg.showModal();
  input.focus();
}
navSearch?.addEventListener("click", openSearch);
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openSearch();
  }
});
// 问答正文来自原站展开后的公开内容；展开时释放相关容器的桌面采样高度。
for (const button of document.querySelectorAll("button[data-answer]")) {
  button.addEventListener("click", () => {
    const title = button.closest("h2,h3,h4");
    if (!title) return;
    const open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", String(!open));
    if (open) {
      title.nextElementSibling?.matches("[data-local-answer]") &&
        title.nextElementSibling.remove();
      return;
    }
    const p = document.createElement("div");
    p.dataset.localAnswer = "";
    p.textContent = button.dataset.answer;
    p.style.cssText =
      "white-space:pre-line;line-height:1.65;padding:12px 16px 20px";
    title.after(p);
    for (
      let el = title.parentElement;
      el && el !== document.body;
      el = el.parentElement
    )
      el.style.height = "auto";
  });
}
const modelList = document.querySelector("[data-virtual-list]"),
  modelSearch = document.querySelector('input[placeholder="Search models..."]');
if (modelList && modelSearch) {
  const rows = [...modelList.children],
    names = rows.map((row) => row.innerText.toLowerCase());
  modelSearch.addEventListener("input", () => {
    const q = modelSearch.value.trim().toLowerCase();
    let offset = 0;
    rows.forEach((row, i) => {
      if (!q) {
        row.style.removeProperty("display");
        row.style.removeProperty("transform");
        return;
      }
      if (!names[i].includes(q)) {
        row.style.display = "none";
        return;
      }
      row.style.removeProperty("display");
      row.style.transform = "translateY(" + offset + "px)";
      offset += row.offsetHeight;
    });
    for (
      let el = modelList;
      el && el !== document.body;
      el = el.parentElement
    ) {
      if (q) el.style.height = el === modelList ? offset + "px" : "auto";
      else el.style.removeProperty("height");
    }
  });
}
