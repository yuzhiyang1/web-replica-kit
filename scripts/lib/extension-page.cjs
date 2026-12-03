const path = require("node:path");
const { chromium } = require("playwright");

// 使用临时用户目录和真实工具栏授权，让批量采集与手动点击使用相同的扩展入口。
async function openCaptureBrowser(device) {
  return chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: process.env.HEADED_QA !== "1",
    ...device,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      "--enable-unsafe-extension-debugging",
      "--load-extension=" + path.resolve(__dirname, "../../chrome"),
    ],
  });
}
async function collectPage(context, page) {
  await page.bringToFront();
  const session = await context.browser().newBrowserCDPSession();
  try {
    const { targetInfos } = await session.send("Target.getTargets", {
      filter: [{ type: "tab" }],
    });
    const target =
      targetInfos.find((t) => t.url === page.url()) ||
      (targetInfos.length === 1 && targetInfos[0]);
    if (!target) throw Error("无法识别要采集的标签");
    const worker =
      context.serviceWorkers().find((w) => w.url().endsWith("/worker.js")) ||
      (await context.waitForEvent("serviceworker", { timeout: 15000 }));
    await session.send("Extensions.triggerAction", {
      id: new URL(worker.url()).host,
      targetId: target.targetId,
    });
    return await worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({
        active: true,
        lastFocusedWindow: true,
      });
      if (tab.url !== url) throw Error("活动标签已切换");
      return exportFullTab(tab.id);
    }, page.url());
  } finally {
    await session.detach();
  }
}
module.exports = { openCaptureBrowser, collectPage };
