importScripts("capture.js", "full-page.js", "visual-sources.js");
async function exportFullTab(tabId) {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func: captureFullPage,
  });
  if (!result?.result) throw Error(result?.error?.message || "整页采集失败");
  return result.result;
}
// 活动标签授权来自工具栏点击；在后台完成采集，弹窗不会出现在图像里。
async function exportTab(tabId, selector) {
  const tab = await chrome.tabs.get(tabId);
  const call = async (func, args) => {
    const [entry] = await chrome.scripting.executeScript({
      target: { tabId },
      func,
      args,
    });
    if (entry.error) throw Error(entry.error.message);
    return entry.result;
  };
  const data = await call(captureRegion, [selector]);
  if (!data) throw Error("选区读取失败，请确认区域完整可见");
  data.assets = [];
  for (const crop of data.crops) {
    try {
      await call(isolateGraphic, [selector, crop.path, false]);
      const active = (
        await chrome.tabs.query({ active: true, windowId: tab.windowId })
      )[0];
      if (active?.id !== tabId) throw Error("采集时标签页已切换");
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: "png",
      });
      // 标签页在异步截图期间发生切换时丢弃结果，避免导出其他页面内容。
      const [after] = await chrome.tabs.query({
        active: true,
        windowId: tab.windowId,
      });
      if (after?.id !== tabId) throw Error("采集时标签页已切换");
      const image = await createImageBitmap(await (await fetch(url)).blob());
      const ratio = image.height / data.viewport[1],
        r = crop.rect;
      const canvas = new OffscreenCanvas(Math.ceil(r.w), Math.ceil(r.h));
      canvas
        .getContext("2d")
        .drawImage(
          image,
          r.x * ratio,
          r.y * ratio,
          r.w * ratio,
          r.h * ratio,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      image.close();
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      data.assets.push("data:image/png;base64," + btoa(binary));
    } finally {
      await call(isolateGraphic, [selector, [], true]);
    }
    if (data.assets.length < data.crops.length)
      await new Promise((r) => setTimeout(r, 550));
  }
  delete data.crops;
  return data;
}
const capturing = new Set();
// 弹窗与批量复测使用同一入口；采集权限仍来自当前标签的工具栏操作。
async function exportGraphicsTab(tabId) {
  const [v] = await chrome.scripting.executeScript({
    target: {tabId}, func: captureVisualSources,
  });
  if (!v?.result) throw Error("绘图资源采集失败");
  return v.result;
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || msg.type !== "capture") return;
  if (capturing.has(msg.tabId)) {
    reply({ error: "该标签页正在采集" });
    return;
  }
  capturing.add(msg.tabId);
  (msg.visual
    ? exportGraphicsTab(msg.tabId)
    : msg.fullPage
      ? exportFullTab(msg.tabId)
      : exportTab(msg.tabId, msg.selector)
  )
    .then(
      (data) => reply({ data }),
      (e) => reply({ error: e.message }),
    )
    .finally(() => capturing.delete(msg.tabId));
  return true;
});
