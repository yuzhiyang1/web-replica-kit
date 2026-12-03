// 独立实现轮播状态机。手势、键盘、按钮和定时器共享同一条切换路径。
const carousel = document.querySelector("#myCarousel");
const slides = [...carousel.querySelectorAll(".carousel-item")];
const dots = [...carousel.querySelectorAll("[data-bs-slide-to]")];
let index = 0,
  moving = false,
  interval,
  hovered = false;
function schedule() {
  clearInterval(interval);
  if (!hovered)
    interval = setInterval(() => {
      const r = carousel.getBoundingClientRect();
      if (!document.hidden && r.bottom > 0 && r.top < innerHeight)
        slideTo(index + 1, 1);
    }, 5000);
}
function slideTo(request, direction) {
  const next = (request + slides.length) % slides.length;
  if (moving || next === index) return;
  moving = true;
  const old = slides[index],
    incoming = slides[next];
  const startClass =
    direction > 0 ? "carousel-item-next" : "carousel-item-prev";
  const motionClass =
    direction > 0 ? "carousel-item-start" : "carousel-item-end";
  dots[index].classList.remove("active");
  dots[index].removeAttribute("aria-current");
  index = next;
  dots[index].classList.add("active");
  dots[index].setAttribute("aria-current", "true");
  incoming.classList.add(startClass);
  void incoming.offsetWidth; // 先布局起始帧，再触发同一 CSS 过渡。
  old.classList.add(motionClass);
  incoming.classList.add(motionClass);
  const done = () => {
    moving = false;
    old.classList.remove("active", motionClass);
    incoming.classList.remove(startClass, motionClass);
    incoming.classList.add("active");
  };
  const duration = parseFloat(getComputedStyle(old).transitionDuration);
  setTimeout(done, Math.round(duration * 1000) + 5);
  schedule();
}
carousel.addEventListener("mouseenter", () => {
  hovered = true;
  schedule();
});
carousel.addEventListener("mouseleave", () => {
  hovered = false;
  schedule();
});
carousel.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-bs-slide-to")) {
    const i = Number(b.dataset.bsSlideTo);
    slideTo(i, Math.sign(i - index));
  } else {
    const step = b.dataset.bsSlide === "next" ? 1 : -1;
    slideTo(index + step, step);
  }
});
carousel.addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  const step = e.key === "ArrowRight" ? 1 : -1;
  slideTo(index + step, step);
});
let touchX = null;
carousel.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") touchX = e.clientX;
});
carousel.addEventListener("pointercancel", () => {
  touchX = null;
});
carousel.addEventListener("pointerup", (e) => {
  if (touchX === null) return;
  const distance = e.clientX - touchX;
  touchX = null;
  if (Math.abs(distance) > 40) {
    const step = distance < 0 ? 1 : -1;
    slideTo(index + step, step);
  }
});
schedule();

// 手机菜单按内容高度展开，结束后恢复流式布局。
const toggle = document.querySelector(".navbar-toggler"),
  menu = document.querySelector("#navbarCollapse");
toggle.addEventListener("click", () => {
  if (menu.classList.contains("collapsing")) return;
  const open = toggle.getAttribute("aria-expanded") !== "true";
  toggle.setAttribute("aria-expanded", String(open));
  menu.style.height = (open ? 0 : menu.offsetHeight) + "px";
  menu.className = "navbar-collapse collapsing";
  void menu.offsetHeight;
  menu.style.height = (open ? menu.scrollHeight : 0) + "px";
  setTimeout(
    () => {
      menu.className = "navbar-collapse collapse" + (open ? " show" : "");
      menu.style.height = "";
    },
    parseFloat(getComputedStyle(menu).transitionDuration) * 1000 + 5,
  );
});
// 主题选择持久化；系统主题变化时只更新 auto 模式。
const themeButton = document.querySelector("#bd-theme"),
  choices = themeButton.nextElementSibling;
const scheme = matchMedia("(prefers-color-scheme: dark)");
function theme(value) {
  if (!["auto", "light", "dark"].includes(value)) value = "auto";
  document.documentElement.dataset.bsTheme =
    value === "auto" ? (scheme.matches ? "dark" : "light") : value;
  for (const b of choices.querySelectorAll("button")) {
    const active = b.dataset.bsThemeValue === value;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", String(active));
    if (active)
      themeButton
        .querySelector("use")
        .setAttribute("href", b.querySelector("use").getAttribute("href"));
  }
  themeButton.setAttribute("aria-label", "Toggle theme (" + value + ")");
}
function dropdown(open) {
  choices.classList.toggle("show", open);
  themeButton.setAttribute("aria-expanded", String(open));
  choices.style.cssText = open
    ? "position:absolute;bottom:100%;top:auto;right:0;left:auto;margin-bottom:2px"
    : "";
}
themeButton.onclick = () => dropdown(!choices.classList.contains("show"));
choices.onclick = (e) => {
  const b = e.target.closest("button");
  if (b) {
    localStorage.setItem("theme", b.dataset.bsThemeValue);
    theme(b.dataset.bsThemeValue);
    dropdown(false);
    themeButton.focus();
  }
};
document.addEventListener("click", (e) => {
  if (!e.target.closest(".bd-mode-toggle")) dropdown(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && choices.classList.contains("show")) {
    dropdown(false);
    themeButton.focus();
  }
});
scheme.addEventListener("change", () => theme(localStorage.getItem("theme")));
theme(localStorage.getItem("theme"));
