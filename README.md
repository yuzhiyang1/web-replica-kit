# Web to Figma

把网页采集到 Figma，复刻成可运行的前端，再用 Chrome 对照原站验收布局和交互。仓库内含 Chrome 采集插件、Figma 导入插件，以及任何能读文件、运行命令的 Agent 都可以使用的 Skill。

## 交给 Agent

打开这个仓库，把这段话发给你的 Agent，替换其中的网址即可。

> 读取 SKILL.md，采集并复刻 [目标网址]。把导航、重复内容和交互区拆成组件，生成桌面和移动端设计包。在 Chrome 对原站和本地执行相同的滚动、悬停或触摸操作，给我预览、验收结果和还存在的差异。

## 自己跑一个示例

准备 Node.js 20+ 和桌面 Chrome，在终端执行以下命令。

```sh
git clone https://github.com/yuzhiyang1/web-to-figma.git
cd web-to-figma
npm ci
npx playwright install chromium --no-shell
npm run demo:carousel
```

示例会采集 Bootstrap 的轮播页、生成本地组件，并在桌面和模拟手机上验收。打开 `out/carousel/site/index.html` 体验复刻页，查看 `out/carousel/responsive-runtime.json` 核对每个状态。要看设计稿，用 Figma 桌面插件导入同目录的 `Carousel.orfig`。

[查看这次实测与截图](examples/carousel/README.md) · [安装两个插件和运行 OpenRouter 示例](docs/usage.md) · [阅读 Skill](SKILL.md)

想测 3D 首页时，用 `npm run demo:immersive` 体验原创驾驶场景。已获 Lusion 复用许可时，执行 `npm run capture:lusion`，然后用 `npm run demo:lusion` 启动离线首页。两条流程均可跳过 Figma。[查看测试范围和运行结果](examples/immersive/README.md)
