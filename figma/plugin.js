// 可通过 Figma 插件或 Desktop Bridge 读取同一份设计回执。只读取用户选中的画框。
function inspectFrame(frame) {
  if (!frame || frame.type !== "FRAME") throw Error("请先选中导入的画框");
  return {
    version: 1,
    id: frame.id,
    name: frame.name,
    width: frame.width,
    height: frame.height,
    layers: frame.children.map((node) => ({
      kind: node.type,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      text: node.type === "TEXT" ? node.characters : null,
      font: node.type === "TEXT" ? node.fontName : null,
      size: node.type === "TEXT" ? node.fontSize : null,
      fill: node.fills[0] ? node.fills[0].type : null,
    })),
  };
}

// 同一个导入函数供本地插件和自动验收调用。失败时撤销本次新建的画框。
async function importCapture(data, imageHashes, batchSection) {
  if (
    data.version !== 1 ||
    !Array.isArray(data.layers) ||
    data.layers.length > 12000 ||
    ![data.width, data.height].every(
      (v) => Number.isFinite(v) && v > 0 && v <= 32768,
    )
  )
    throw Error("不支持的文件版本、画布尺寸或图层数量");
  const paint = (c) => ({
    type: "SOLID",
    color: { r: c[0] / 255, g: c[1] / 255, b: c[2] / 255 },
    opacity: c[3] / 255,
  });
  const fonts = await figma.listAvailableFontsAsync(),
    loaded = new Set(),
    warnings = new Set();
  const normalized = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const weights = {
    thin: 100,
    extralight: 200,
    light: 300,
    regular: 400,
    book: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
    extrabold: 800,
    black: 900,
  };
  async function font(layer) {
    const available = fonts.map((x) => x.fontName);
    const wanted = normalized(layer.family);
    let choices = available.filter((x) => normalized(x.family) === wanted);
    // Chrome 有时返回带字重的字体全名，而 Figma 将字族和字重放在两个字段里。
    if (!choices.length)
      choices = available.filter((x) => normalized(x.family + x.style) === wanted);
    if (!choices.length) {
      warnings.add(layer.family + " → Inter");
      choices = fonts
        .map((x) => x.fontName)
        .filter((x) => x.family === "Inter");
    }
    const distance = (f) =>
      Math.abs((weights[normalized(f.style)] || 400) - layer.weight) +
      (/italic/i.test(f.style) ? 1000 : 0);
    choices.sort((a, b) => distance(a) - distance(b));
    const best = choices[0];
    if (!best) throw Error("找不到可用字体");
    const key = JSON.stringify(best);
    if (!loaded.has(key)) {
      await figma.loadFontAsync(best);
      loaded.add(key);
    }
    return best;
  }
  const origin = figma.currentPage.children.reduce(
    (right, n) => Math.max(right, n.x + n.width),
    0,
  );
  const root = figma.createFrame();
  try {
    root.name = data.name + " · 网页采集";
    root.x = origin + 100;
    root.resize(data.width, data.height);
    if (batchSection) {
      // 瀑布式摆放长短页面，在固定列数内选择当前最短的一列。
      const bottoms = Array(8).fill(72);
      for (const child of batchSection.children) {
        const column = Math.max(
          0,
          Math.min(7, Math.round((child.x - 48) / 1550)),
        );
        bottoms[column] = Math.max(
          bottoms[column],
          child.y + child.height + 120,
        );
      }
      const col = bottoms.indexOf(Math.min(...bottoms));
      batchSection.appendChild(root);
      root.x = 48 + col * 1550;
      root.y = bottoms[col];
      root.setPluginData("signature", data.signature);
      batchSection.resizeWithoutConstraints(
        Math.max(batchSection.width, root.x + root.width + 48),
        Math.max(batchSection.height, root.y + root.height + 72),
      );
    }
    root.fills = [paint(data.background)];
    root.clipsContent = true;
    const hashes =
      imageHashes ||
      data.assets.map(
        (url) => figma.createImage(figma.base64Decode(url.split(",")[1])).hash,
      );
    for (const l of data.layers) {
      if (![l.x, l.y, l.w, l.h].every(Number.isFinite) || l.w <= 0 || l.h <= 0)
        throw Error("无效图层尺寸");
      let node;
      if (l.type === "text") {
        const selected = await font(l);
        node = figma.createText();
        root.appendChild(node);
        node.fontName = selected;
        node.fontSize = l.size;
        node.letterSpacing = { value: l.spacing, unit: "PIXELS" };
        node.characters = l.text;
        node.fills = [paint(l.fill)];
        node.name = l.text.slice(0, 55);
      } else {
        node = figma.createRectangle();
        root.appendChild(node);
        node.resize(l.w, l.h);
        node.name = l.name;
        if (l.type === "image") {
          if (!hashes[l.asset]) throw Error("采集文件缺少图像");
          node.fills = [
            { type: "IMAGE", scaleMode: "FILL", imageHash: hashes[l.asset] },
          ];
        } else if (l.type === "box") {
          node.fills = l.fill[3] ? [paint(l.fill)] : [];
          node.cornerRadius = Math.max(0, l.radius);
          if (l.border) {
            node.strokes = [paint(l.stroke)];
            node.strokeWeight = l.border;
          }
        } else throw Error("未知图层类型");
      }
      node.x = l.x;
      node.y = l.type === "text" ? l.y + (l.h - node.height) / 2 : l.y;
    }
    if (!batchSection) {
      figma.currentPage.selection = [root];
      figma.viewport.scrollAndZoomIntoView([root]);
    }
    return { id: root.id, layers: root.children.length, fonts: [...warnings] };
  } catch (error) {
    root.remove();
    throw error;
  }
}
// 独立插件入口。
figma.showUI(__html__, { width: 380, height: 235 });
let section;
figma.ui.onmessage = async (msg) => {
  try {
    if (msg.type === "inspect") {
      const selected = figma.currentPage.selection[0];
      if (selected && selected.type === "SECTION") {
        // 普通开发插件从用户提供的文件链接提取 key，画框尺寸直接从当前设计读取。
        const match = /^https:\/\/(?:www\.)?figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)(?:[/?#]|$)/.exec(String(msg.fileUrl || "").trim());
        if (!match) throw Error("导出分区前，请填写当前 Figma 设计文件的链接");
        const frames = selected.children.filter(node => node.type === "FRAME").map(frame => ({
          id: frame.id, name: frame.name, width: frame.width, height: frame.height,
          layers: frame.children.length, text: frame.children.filter(node => node.type === "TEXT").length
        }));
        if (!frames.length) throw Error("选中的分区没有画框");
        figma.ui.postMessage({receipt: {fileKey: match[1], id: selected.id, frames}});
      } else {
        figma.ui.postMessage({receipt: inspectFrame(selected)});
      }
      return;
    }
    if (msg.type !== "import") return;
    const data = msg.capture;
    if (data.batch && data.signature) {
      if (!section) {
        section = figma.currentPage.children.find(
          (n) =>
            n.type === "SECTION" &&
            n.getPluginData("fullCaptureBatch") === data.batch,
        );
        if (!section) {
          const below = figma.currentPage.children.reduce(
            (y, n) => Math.max(y, n.y + n.height),
            0,
          );
          section = figma.createSection();
          section.name = data.batch;
          section.y = below + 240;
          section.setPluginData("fullCaptureBatch", data.batch);
        }
      }
      const existing = section.children.find(
        (n) => n.getPluginData("signature") === data.signature,
      );
      const previous =
        data.previousSignature &&
        section.children.find(
          (n) => n.getPluginData("signature") === data.previousSignature,
        );
      const result = existing
        ? { id: existing.id, layers: existing.children.length, fonts: [] }
        : await importCapture(data, null, section);
      if (!existing && previous) {
        const updated = await figma.getNodeByIdAsync(result.id);
        updated.x = previous.x;
        updated.y = previous.y;
        previous.remove();
      }
      figma.ui.postMessage({
        completed: true,
        name: data.name,
        section: section.id,
        ...result,
      });
      return;
    }
    const result = await importCapture(data);
    const status =
      "已导入 " + result.layers + " 层。" + result.fonts.join("，");
    figma.notify(status);
    figma.ui.postMessage({
      status,
      completed: true,
      id: result.id,
      layers: result.layers,
    });
  } catch (e) {
    figma.ui.postMessage({ status: e.message, failed: true });
  }
};
