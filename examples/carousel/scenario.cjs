const source = "https://getbootstrap.com/docs/5.3/examples/carousel/";
const top = {
  nav: ".navbar",
  stage: "#myCarousel",
  title: ".carousel-item.active h1",
  card: ".marketing .col-lg-4:first-child",
  feature: ".marketing > hr:first-of-type + .featurette",
};
const indicatorStates = ["light", "dark"].flatMap((theme) =>
  [0, 1, 2].map((i) => `indicator-${theme}-${i + 1}`),
);
const desktop = [
  ...indicatorStates,
  "initial",
  "cta-hover",
  "hover-pauses",
  "leave-resumes",
  "arrow-transition",
  "keyboard",
  "theme",
  "scroll-down",
  "scroll-up",
  "page-bottom",
];
const mobile = [
  ...indicatorStates,
  "initial",
  "menu-open",
  "menu-closed",
  "swipe-slide",
  "dark-theme",
  "drag-hold",
  "drag-return",
  "scroll-down",
  "scroll-up",
  "page-bottom",
];
async function swipe(context, page, x, y, dx, dy, releaseMs = 18) {
  const session = await context.newCDPSession(page);
  try {
    // CDP 的事件时间使用秒。显式指定整条轨迹，避免驱动往返耗时改变抬指速度。
    // 回放已完成的输入轨迹，避免下一触点的时间戳落在浏览器的未来。
    const epoch = Date.now() / 1000 - 1;
    const send = (type, points, ms) =>
      session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points,
        timestamp: epoch + ms / 1000,
      });
    await send("touchStart", [{ x, y }], 0);
    await page.waitForTimeout(18);
    for (let i = 1; i <= 10; i++) {
      await send(
        "touchMove",
        [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }],
        i * 18,
      );
      await page.waitForTimeout(i === 10 ? releaseMs : 18);
    }
    await send("touchEnd", [], 180 + releaseMs);
  } finally {
    await session.detach();
  }
}
async function run({ page, context, profile, checkpoint }) {
  const stage = page.locator("#myCarousel"),
    slides = stage.locator(".carousel-item");
  const active = async (i) =>
    slides.nth(i).evaluate((el) => el.classList.contains("active"));
  const waitSlide = (i) =>
    page.waitForFunction(
      (i) => {
        const items = document.querySelectorAll(".carousel-item");
        return (
          items[i]?.classList.contains("active") &&
          !document.querySelector(".carousel-item-start,.carousel-item-end")
        );
      },
      i,
      { timeout: 8500 },
    );
  const waitScroll = () =>
    page.evaluate(async () => {
      // 等待惯性滚动停止，避免把不同设备的瞬时滚动量当成布局误差。
      let last = scrollY,
        same = 0;
      for (let i = 0; i < 60 && same < 4; i++) {
        await new Promise((r) => setTimeout(r, 45));
        const y = scrollY;
        same = last === y ? same + 1 : 0;
        last = y;
      }
    });
  const isMobile = profile === "mobile";
  await checkpoint(
    "initial",
    top,
    {
      first: await active(0),
      responsiveNav:
        (await page.locator(".navbar-toggler").isVisible()) === isMobile,
    },
    true,
  );
  if (!isMobile) {
    const cta = stage.locator(".active .btn");
    const base = await cta.evaluate((e) => getComputedStyle(e).backgroundColor);
    await cta.hover();
    await page.waitForTimeout(250);
    await checkpoint(
      "cta-hover",
      { cta: ".carousel-item.active .btn" },
      {
        colorChanged:
          base !==
          (await cta.evaluate((e) => getComputedStyle(e).backgroundColor)),
      },
    );
    await page.waitForTimeout(5400);
    await checkpoint(
      "hover-pauses",
      { title: ".carousel-item.active h1" },
      { stillFirst: await active(0) },
      false,
      { waitMs: 5400 },
    );
    await page.locator(".navbar-brand").hover();
    await waitSlide(1);
    await checkpoint(
      "leave-resumes",
      { title: ".carousel-item.active h1" },
      { second: await active(1) },
    );
    await stage.locator(".carousel-control-next").click();
    // 连续读取过渡中的实时 transform，区分真实横移和瞬间换图。
    const animation = await slides.nth(1).evaluate(async (el) => {
      const values = [];
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        values.push(new DOMMatrix(getComputedStyle(el).transform).m41);
      }
      return values;
    });
    await waitSlide(2);
    await checkpoint(
      "arrow-transition",
      { title: ".carousel-item.active h1", slide: ".carousel-item.active" },
      {
        movingLeft:
          animation.at(-1) < animation[0] && animation.some((v) => v < 0),
        third: await active(2),
      },
      false,
      { translateX: animation },
    );
    await page.keyboard.press("ArrowLeft");
    await waitSlide(1);
    await checkpoint(
      "keyboard",
      { title: ".carousel-item.active h1" },
      { second: await active(1) },
    );
  } else {
    const menu = page.locator(".navbar-toggler");
    await menu.tap();
    await page.locator("#navbarCollapse.show").waitFor();
    await checkpoint(
      "menu-open",
      { nav: ".navbar", menu: "#navbarCollapse", input: "input[type=search]" },
      { expanded: (await menu.getAttribute("aria-expanded")) === "true" },
      true,
    );
    await menu.tap();
    await page.locator("#navbarCollapse").waitFor({ state: "hidden" });
    await checkpoint(
      "menu-closed",
      { nav: ".navbar" },
      { collapsed: (await menu.getAttribute("aria-expanded")) === "false" },
    );
    await stage.locator('[data-bs-slide-to="0"]').tap();
    await waitSlide(0);
    await swipe(context, page, 310, 185, -200, 0);
    await waitSlide(1);
    await checkpoint(
      "swipe-slide",
      { title: ".carousel-item.active h1" },
      { second: await active(1) },
    );
  }
  const choose = async (el) => (isMobile ? el.tap() : el.click());
  // 三个点击区包含透明边框，可见横线与实际命中区域需要分别测量。
  const indicators = stage.locator(".carousel-indicators button");
  async function checkIndicators(theme) {
    for (const i of [0, 1, 2]) {
      await choose(indicators.nth(i));
      await waitSlide(i);
      await indicators.evaluateAll(async (buttons) => {
        await Promise.all(
          buttons.flatMap((b) => b.getAnimations()).map((a) => a.finished),
        );
      });
      const bars = await indicators.evaluateAll((buttons) =>
        buttons.map((b) => {
          const s = getComputedStyle(b),
            r = b.getBoundingClientRect();
          return {
            x: r.x,
            width: r.width,
            hitHeight: r.height,
            height: s.height,
            color: s.backgroundColor,
            clip: s.backgroundClip,
            opacity: s.opacity,
            active: b.classList.contains("active"),
            current: b.getAttribute("aria-current"),
            top: s.borderTop,
            bottom: s.borderBottom,
          };
        }),
      );
      const color = theme === "dark" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)";
      const edge = "10px solid rgba(0, 0, 0, 0)";
      const selectors = Object.fromEntries(
        bars.map((_, n) => [
          "bar" + n,
          `.carousel-indicators button:nth-child(${n + 1})`,
        ]),
      );
      await checkpoint(
        `indicator-${theme}-${i + 1}`,
        selectors,
        {
          count: bars.length === 3,
          geometry: bars.every(
            (b, n) =>
              b.width === 30 &&
              b.height === "3px" &&
              b.hitHeight === 23 &&
              (!n || b.x - bars[n - 1].x === 36),
          ),
          paint: bars.every(
            (b) =>
              b.color === color &&
              b.clip === "padding-box" &&
              b.top === edge &&
              b.bottom === edge,
          ),
          selected: bars.every(
            (b, n) =>
              b.active === (n === i) &&
              b.current === (n === i ? "true" : null) &&
              b.opacity === (n === i ? "1" : "0.5"),
          ),
        },
        false,
        { bars },
      );
    }
  }
  await checkIndicators("light");
  await choose(page.locator("#bd-theme"));
  await choose(page.locator('[data-bs-theme-value="dark"]'));
  await checkIndicators("dark");
  await checkpoint(
    isMobile ? "dark-theme" : "theme",
    { nav: ".navbar", card: ".marketing .col-lg-4:first-child" },
    {
      dark:
        (await page.locator("html").getAttribute("data-bs-theme")) === "dark",
    },
  );
  const { height, width } = page.viewportSize();
  const scroll = async (sign, releaseMs = 18) => {
    if (isMobile)
      await swipe(
        context,
        page,
        width / 2,
        sign > 0 ? height * 0.82 : height * 0.3,
        0,
        -sign * height * 0.5,
        releaseMs,
      );
    else {
      await page.mouse.move(width * 0.6, height * 0.85);
      await page.mouse.wheel(0, sign * 960);
    }
    await waitScroll();
  };
  if (isMobile) {
    await scroll(1, 160);
    await checkpoint(
      "drag-hold",
      { nav: ".navbar" },
      { moved: await page.evaluate(() => scrollY > 150) },
      false,
      { releaseMs: 160 },
    );
    await scroll(-1, 160);
    await checkpoint(
      "drag-return",
      { nav: ".navbar" },
      { returned: await page.evaluate(() => scrollY <= 1) },
    );
  }
  await scroll(1);
  const down = await page.evaluate(() => scrollY);
  const pinned = () =>
    page
      .locator(".navbar")
      .evaluate((el) => Math.abs(el.getBoundingClientRect().top) < 1);
  await checkpoint(
    "scroll-down",
    { nav: ".navbar" },
    {
      moved: down > 150,
      pinned: await pinned(),
      ...(isMobile ? { inertia: down > height * 0.5 + 100 } : {}),
    },
  );
  await scroll(-1);
  await checkpoint(
    "scroll-up",
    { nav: ".navbar" },
    {
      reversed: (await page.evaluate(() => scrollY)) < down,
      pinned: await pinned(),
    },
  );
  // 最后独立检查页尾边界，避免初次滑动匹配掩盖整页高度错误。
  const atBottom = () =>
    page.evaluate(
      () =>
        Math.abs(
          scrollY + innerHeight - document.documentElement.scrollHeight,
        ) <= 1,
    );
  for (let i = 0; i < 15 && !(await atBottom()); i++) await scroll(1);
  await checkpoint(
    "page-bottom",
    { nav: ".navbar", footer: "footer", back: "footer .float-end a" },
    { atBottom: await atBottom(), pinned: await pinned() },
  );
}
module.exports = { source, required: { desktop, mobile }, run };
