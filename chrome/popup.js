async function collect(e) {
  const button = e.currentTarget,
    status = document.querySelector("#status");
  button.disabled = true;
  try {
    const tab = (
      await chrome.tabs.query({ active: true, currentWindow: true })
    )[0];
    const reply = await chrome.runtime.sendMessage({
      type: "capture",
      visual: button.id === "visual",
      fullPage: button.id === "full",
      tabId: tab.id,
      selector: document.querySelector("#selector").value,
    });
    if (reply.error) throw Error(reply.error);
    const data = reply.data;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      data.kind === "visual-sources"
        ? "visual-sources.json"
        : "web-design.capture.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    status.textContent = data.files
      ? "已检查 " +
        data.files.length +
        " 个脚本，列出 " + data.resources.length + " 个图形或媒体资源，读取失败 " +
        data.skipped.length +
        " 个"
      : "已导出 " + (data.nodes || data.layers).length + " 个节点";
  } catch (err) {
    status.textContent = err.message;
  } finally {
    button.disabled = false;
  }
}
document.querySelector("#capture").onclick = collect;
document.querySelector("#full").onclick = collect;
document.querySelector("#visual").onclick = collect;
