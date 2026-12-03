// 全页采集只在用户授权的活动标签运行。连续滚动触发懒加载，并在 finally 恢复原视图。
async function captureFullPage() {
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const doc = document.scrollingElement;
  const ports = [
    doc,
    ...[...document.querySelectorAll("main,section,div,article,aside")].filter(
      (el) => {
        const r = el.getBoundingClientRect(),
          style = getComputedStyle(el);
        return (
          r.width > 160 &&
          r.height > 180 &&
          el.scrollHeight > el.clientHeight + 80 &&
          /auto|scroll/.test(style.overflowY)
        );
      },
    ),
  ];
  // 滚动一遍后 once 入场动画已经播放。保留第一次进入前的透明度和偏移，交给复刻页面重播。
  const revealOffsets = new WeakMap();
  for (const el of document.querySelectorAll(
    "main div,main section,main article",
  )) {
    const css = getComputedStyle(el);
    if (css.opacity !== "0" || css.transform === "none") continue;
    const m = new DOMMatrix(css.transform);
    if (
      m.a === 1 &&
      m.d === 1 &&
      m.b === 0 &&
      m.c === 0 &&
      m.e === 0 &&
      m.f > 0 &&
      m.f <= 40
    )
      revealOffsets.set(el, m.f);
  }
  const saved = ports.map((el) => el.scrollTop),
    scrolls = [];
  const animationSamples = [];
  const restore = () =>
    ports.forEach((el, i) =>
      el.scrollTo({ top: saved[i], behavior: "instant" }),
    );
  const ignored = new Set([
    "SCRIPT",
    "STYLE",
    "LINK",
    "META",
    "BASE",
    "NOSCRIPT",
    "TEMPLATE",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "SOURCE",
    "TRACK",
  ]);
  try {
    for (const el of ports) {
      el.scrollTo({ top: 0, behavior: "instant" });
      const points = [];
      let atBottom = false;
      for (let step = 0; step < 1800; step++) {
        points.push(el.scrollTop);
        const end = el.scrollHeight - el.clientHeight;
        if (el.scrollTop >= end - 1) {
          await delay(170);
          if (el.scrollTop >= el.scrollHeight - el.clientHeight - 1) {
            atBottom = true;
            break;
          }
        }
        const next = Math.min(
          el.scrollHeight - el.clientHeight,
          el.scrollTop + Math.max(120, Math.floor(el.clientHeight * 0.85)),
        );
        el.scrollTo({ top: next, behavior: "instant" });
        await delay(180);
        if (points.length > 2 && points.at(-1) === points.at(-2)) break;
      }
      scrolls.push({
        tag: el.tagName,
        client: el.clientHeight,
        height: el.scrollHeight,
        points,
        atBottom,
      });
      el.scrollTo({ top: 0, behavior: "instant" });
    }
    await document.fonts.ready;
    await delay(950);
    // 读取实际 DOM 变换序列，为独立实现建立运动基准。只观测首页轨道场景的直接子节点。
    const field =
      location.pathname === "/" &&
      document.querySelector("main section canvas");
    const moving = field
      ? [...field.parentElement.children].filter((n) => n.tagName !== "CANVAS")
      : [];
    const sampled = new Map(moving.map((el) => [el, []]));
    const begin = performance.now();
    if (moving.length)
      for (let i = 0; i < 20; i++) {
        for (const el of moving)
          sampled
            .get(el)
            .push([
              Math.round(performance.now() - begin),
              getComputedStyle(el).transform,
              getComputedStyle(el).opacity,
            ]);
        await delay(90);
      }
    const props =
      "display position box-sizing width height min-width max-width min-height max-height aspect-ratio top right bottom left float clear margin-top margin-right margin-bottom margin-left padding-top padding-right padding-bottom padding-left overflow-x overflow-y overflow-wrap white-space word-break text-overflow text-align text-transform text-decoration-line text-decoration-color text-decoration-thickness text-underline-offset vertical-align list-style-type list-style-position color font-family font-weight font-size font-style line-height letter-spacing font-variant-numeric tab-size direction writing-mode align-content align-items align-self justify-content justify-items justify-self flex-direction flex-wrap flex-grow flex-shrink flex-basis order gap grid-template-columns grid-template-rows grid-auto-flow grid-auto-rows grid-column-start grid-column-end grid-row-start grid-row-end background-color background-image background-size background-position background-repeat background-clip -webkit-text-fill-color border-collapse border-spacing table-layout column-count column-gap border-top-width border-right-width border-bottom-width border-left-width border-top-style border-right-style border-bottom-style border-left-style border-top-color border-right-color border-bottom-color border-left-color border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius box-shadow text-shadow opacity visibility transform transform-origin translate rotate scale perspective transform-style backface-visibility z-index isolation mix-blend-mode filter backdrop-filter clip-path mask-image mask-size mask-repeat mask-position pointer-events cursor object-fit object-position appearance fill stroke stroke-width paint-order contain content-visibility scrollbar-width".split(
        " ",
      );
    const sizing = new Set(
      "width height min-width max-width min-height max-height top right bottom left flex-basis grid-template-columns grid-template-rows margin-left margin-right".split(
        " ",
      ),
    );
    const frame = document.createElement("iframe");
    frame.style.cssText = "display:none!important";
    document.body.append(frame);
    const defaults = new Map(),
      styles = [],
      styleIds = new Map(),
      nodes = [],
      fonts = [],
      warnings = [];
    function defaultStyle(tag) {
      if (defaults.has(tag)) return defaults.get(tag);
      const el = frame.contentDocument.createElement(tag);
      frame.contentDocument.body.append(el);
      const s = frame.contentWindow.getComputedStyle(el);
      const values = props.map((p) => s.getPropertyValue(p));
      defaults.set(tag, values);
      return values;
    }
    function styleOf(el, tag, pseudo) {
      const s = getComputedStyle(el, pseudo);
      const base = defaultStyle(tag),
        rules = {};
      const typed = !pseudo && el.computedStyleMap?.();
      props.forEach((p, i) => {
        let v = s.getPropertyValue(p);
        if (typed && sizing.has(p)) {
          try {
            const t = typed.get(p)?.toString();
            if (t && !/var\(|anchor\(/.test(t)) v = t;
          } catch {}
        }
        // UA 默认字号和当前父元素的字号可能不同，继承型属性必须显式保存。
        if (
          v &&
          (v !== base[i] ||
            /^(font-|line-height|letter-spacing|color$|text-align|white-space|visibility|pointer-events|border-.*-width)/.test(
              p,
            ))
        )
          rules[p] = v;
      });
      if (pseudo) rules.content = s.content;
      const key = JSON.stringify(rules);
      let id = styleIds.get(key);
      if (id === undefined) {
        id = styles.length;
        styles.push(rules);
        styleIds.set(key, id);
      }
      return id;
    }
    const cssFonts = new Set();
    function readRules(rules, base) {
      for (const rule of rules) {
        if (rule.type === CSSRule.FONT_FACE_RULE) {
          const src = rule.style
            .getPropertyValue("src")
            .replace(
              /url\(["']?([^)"']+)["']?\)/g,
              (_, url) => 'url("' + new URL(url, base).href + '")',
            );
          const entry = {
            family: rule.style.fontFamily,
            weight: rule.style.fontWeight,
            style: rule.style.fontStyle,
            range: rule.style.getPropertyValue("unicode-range"),
            src,
          };
          const key = JSON.stringify(entry);
          if (!cssFonts.has(key)) {
            cssFonts.add(key);
            fonts.push(entry);
          }
        } else if (rule.cssRules) readRules(rule.cssRules, base);
      }
    }
    for (const sheet of document.styleSheets) {
      try {
        readRules(sheet.cssRules, sheet.href || document.baseURI);
      } catch {}
    }
    const rect = (r) =>
      [r.left + scrollX, r.top + scrollY, r.width, r.height].map(
        (v) => Math.round(v * 100) / 100,
      );
    const attrs = [
      "role",
      "aria-label",
      "aria-expanded",
      "data-hero-actions",
      "data-hero-copy",
      "aria-selected",
      "aria-hidden",
      "aria-controls",
      "aria-haspopup",
      "title",
      "alt",
      "placeholder",
      "colspan",
      "rowspan",
      "datetime",
      "open",
      "type",
      "start",
      "scope",
      "dir",
      "lang",
    ];
    // SVG 只保留图形描述；丢弃脚本、事件处理器及外部嵌套内容。
    function vector(el) {
      const copy = el.cloneNode(true);
      copy
        .querySelectorAll("script,foreignObject,style,iframe,animate,set")
        .forEach((n) => n.remove());
      const originals = [el, ...el.querySelectorAll("*")].filter(
        (n) => !n.closest("script,foreignObject,style,iframe,animate,set"),
      );
      [copy, ...copy.querySelectorAll("*")].forEach((n, i) => {
        for (const a of [...n.attributes])
          if (
            /^on|^style$|^class$/i.test(a.name) ||
            (/href$/i.test(a.name) && !a.value.startsWith("#"))
          )
            n.removeAttribute(a.name);
        const source = originals[i];
        if (!source) return;
        const s = getComputedStyle(source);
        for (const k of [
          "fill",
          "stroke",
          "stroke-width",
          "color",
          "opacity",
          "stroke-linecap",
          "stroke-linejoin",
          "fill-opacity",
          "stroke-opacity",
        ]) {
          const val = s.getPropertyValue(k);
          if (val && !/url\(["']?https?:/.test(val))
            n.style.setProperty(k, val);
        }
      });
      return new XMLSerializer().serializeToString(copy);
    }
    const ids = new WeakMap();
    function visit(el) {
      if (ignored.has(el.tagName) || el === frame) return null;
      const s = getComputedStyle(el);
      if (s.display === "none" || el.hidden) return null;
      const tag = el.tagName.toLowerCase(),
        id = nodes.length;
      const n = {
        tag,
        cls: styleOf(el, tag === "svg" ? "span" : tag),
        box: rect(el.getBoundingClientRect()),
        children: [],
      };
      if (revealOffsets.has(el)) n.revealOffset = revealOffsets.get(el);
      nodes.push(n);
      ids.set(el, id);
      if (el.id) n.anchor = el.id;
      for (const a of attrs) {
        if (el.hasAttribute(a)) (n.attrs ??= {})[a] = el.getAttribute(a);
      }
      if (tag === "a" && /^(https?:|mailto:|tel:)/i.test(el.href))
        n.href = el.href;
      if (tag === "img") n.src = el.currentSrc || el.src;
      if (tag === "video") n.poster = el.poster || "";
      if (tag === "svg") {
        n.svg = vector(el);
        return id;
      }
      if (tag === "canvas") {
        try {
          n.bitmap = el.toDataURL("image/png");
        } catch {
          warnings.push("跨域画布 " + id);
        }
        n.buffer = [el.width, el.height];
      }
      if (sampled.has(el))
        animationSamples.push({ id, frames: sampled.get(el) });
      for (const pseudo of ["before", "after"]) {
        const ps = getComputedStyle(el, "::" + pseudo);
        if (!["none", "normal"].includes(ps.content))
          n[pseudo] = styleOf(el, "span", "::" + pseudo);
      }
      for (const child of el.childNodes) {
        if (child.nodeType === 1) {
          const sub = visit(child);
          if (sub !== null) n.children.push(sub);
        } else if (child.nodeType === 3 && child.textContent) {
          const range = document.createRange();
          range.selectNodeContents(child);
          const text = { text: child.textContent };
          if (text.text.trim()) text.box = rect(range.getBoundingClientRect());
          n.children.push(text);
        }
      }
      return id;
    }
    const heightBeforeControls = doc.scrollHeight;
    const virtualLists = [],
      disclosures = [];
    try {
      visit(document.body);
      // 虚拟列表在滚动时卸载行。逐屏读取每个新行，按业务链接或行号去重，再挂回同一列表。
      for (const list of document.querySelectorAll(
        "ul,[role=list],[role=rowgroup],[data-virtualized]",
      )) {
        if (
          !ids.has(list) ||
          list.offsetHeight < innerHeight * 2 ||
          !Array.from(list.children).some(
            (el) => getComputedStyle(el).position === "absolute",
          )
        )
          continue;
        const rows = new Map(),
          parent = nodes[ids.get(list)];
        const identify = (row) =>
          row.getAttribute("data-index") ||
          row.querySelector("a[href]")?.href ||
          row.innerText.trim().slice(0, 100);
        for (const row of list.children) {
          const id = identify(row);
          if (id && ids.has(row)) rows.set(id, ids.get(row));
        }
        let port = list.parentElement;
        while (
          port &&
          !(
            port.scrollHeight > port.clientHeight + 40 &&
            /auto|scroll/.test(getComputedStyle(port).overflowY)
          )
        )
          port = port.parentElement;
        port = port || doc;
        const start = Math.max(
          0,
          list.getBoundingClientRect().top +
            port.scrollTop -
            (port === doc ? 0 : port.getBoundingClientRect().top),
        );
        for (
          let y = start;
          y < start + list.offsetHeight + port.clientHeight;
          y += Math.max(120, port.clientHeight * 0.8)
        ) {
          port.scrollTo({ top: y, behavior: "instant" });
          await delay(100);
          for (const row of list.children) {
            const id = identify(row);
            if (id && !rows.has(id)) {
              const child = visit(row);
              if (child !== null) rows.set(id, child);
            }
          }
          if (port.scrollTop + port.clientHeight >= port.scrollHeight - 1)
            break;
        }
        parent.children = [...rows.values()];
        virtualLists.push({ id: ids.get(list), rows: rows.size });
        port.scrollTo({ top: 0, behavior: "instant" });
      }
      // 只展开可逆的问答披露控件；保留实际回答并恢复折叠状态。
      for (const button of document.querySelectorAll(
        "main h2 button[aria-expanded=false],main h3 button[aria-expanded=false],main h4 button[aria-expanded=false]",
      )) {
        if (
          !ids.has(button) ||
          !button.innerText.includes("?") ||
          button.hasAttribute("aria-haspopup")
        )
          continue;
        const heading = button.closest("h2,h3,h4");
        button.click();
        try {
          await delay(75);
          const answer = heading.nextElementSibling;
          if (
            button.getAttribute("aria-expanded") === "true" &&
            answer?.innerText.trim()
          )
            disclosures.push({
              button: ids.get(button),
              answer: answer.innerText.trim(),
            });
        } finally {
          if (button.getAttribute("aria-expanded") === "true") button.click();
        }
      }
    } finally {
      frame.remove();
    }
    return {
      version: 2,
      kind: "full-page",
      source: location.href,
      name: document.title,
      width: doc.clientWidth,
      height: disclosures.length ? heightBeforeControls : doc.scrollHeight,
      viewport: [innerWidth, innerHeight],
      // 包含尚未初始化的画布；位图尺寸和 CSS 盒尺寸不能单独证明场景已就绪。
      canvasSurfaces: Array.from(document.querySelectorAll("canvas"), (canvas) => {
        const box = canvas.getBoundingClientRect();
        return {
          id: canvas.id || null,
          buffer: [canvas.width, canvas.height],
          css: [box.width, box.height],
        };
      }),
      scrolls,
      nodes,
      styles,
      fonts,
      animationSamples,
      virtualLists,
      disclosures,
      warnings,
      htmlStyle: {
        background: getComputedStyle(document.documentElement).backgroundColor,
        colorScheme: getComputedStyle(document.documentElement).colorScheme,
        fontSize: getComputedStyle(document.documentElement).fontSize,
      },
    };
  } finally {
    restore();
  }
}
