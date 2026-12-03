# Bootstrap Carousel 实测

选用 Bootstrap 官方轮播示例，验证同一套采集插件和运行时验收工具换站后的效果。Chrome 扩展在桌面和移动视口分别滚动采集整页。本地按导航、轮播、主题选择器、卡片和图文区块生成 HTML，复用了原站公开的 CSS、图标和内容，独立实现轮播、触屏菜单和主题切换。[原站](https://getbootstrap.com/docs/5.3/examples/carousel/) · [资源授权](NOTICE.txt)

## 这次还原到了什么程度

2026-12-03 使用 Chrome 158 对线上原站和本地复刻执行同一组输入，比较文字、计算样式、关键元素边界、整页高度和交互状态。移动端使用 Chrome 触屏模拟。

| 视口 | 检查 | 操作 |
| --- | --- | --- |
| 桌面 1440 × 900 | 16 项 | 悬停暂停、移出恢复、点击与键盘切页、主题、双向滚动和页尾 |
| 模拟手机 390 × 844 | 16 项 | 触摸菜单、横滑切页、主题、停指拖动、惯性滑动、返回和页尾 |

浅色和深色主题各逐个选中三页轮播，核对指示条的选中状态、颜色、透明度及位置。每条可见区域为 30 × 3 CSS px，横向间距为 6 px，上下各有 10 px 的透明点击区。此前组件遗漏了 Bootstrap 样式选择器依赖的按钮属性，浏览器显示了默认按钮外观。

### 手机滑一下为什么曾差 341 px

原验收脚本给两边发送相同坐标，每次等待 CDP 响应再休眠 18 ms，浏览器收到的时间间隔会变。四轮交替测试中，原站自己就出现过 407 和 742 px 的落点。本地也出现过 407 和 802 px。记录显示，两页在抬指时均滚动 407 px，之后产生的惯性位移随输入时序变化。旧断言只检查页面确实滚动，曾把这组差异判为通过。[24 次手势记录](evidence/scroll-diagnosis.json)

现在回放相同的坐标与事件时间戳，分别测停指和快速抬指。原站与复刻页的稳定滚动坐标相差超过 4 CSS px 时验收失败，抵达页底的检查另外执行。整页高度分别为桌面 3208 和移动 4070 CSS px。[三轮结果](evidence/scroll-retest.json) · [完整状态与截图索引](evidence/responsive-runtime.json)

### 实际导入 Figma

通过 Figma 桌面 Bridge 把设计包交给仓库插件的导入处理函数，导入后再独立读取真实节点。首轮发现 CSS 通用族 `system-ui` 被换成 Inter；修正后采到了 Chrome 实际使用的 Microsoft YaHei UI，Figma 能匹配 Regular 和 Light。桌面画框为 1440 × 3208，含 42 个可编辑文字图层和 2 块底图；移动画框为 390 × 4070，含 46 个文字图层和 3 块底图。

回读已核对文字内容、字号、字体、水平起点、行中心和底图哈希。Figma 的自动文字框宽度仍与 Chrome 文本范围有差异，最大为桌面 13.34 px、移动 6.38 px，均出现在末尾带空格的标题片段。这里测的是本机 Chrome 和 Figma，移动浏览器使用设备模拟。[已导入的设计包](evidence/Carousel.orfig) · [字体和图层回读](evidence/figma-readback.json)

| 桌面首屏 | 手机菜单展开 |
| --- | --- |
| [![桌面复刻首屏](evidence/desktop-local-initial.png)](evidence/desktop-local-initial.png) | [![移动复刻菜单展开](evidence/mobile-local-menu-open.png)](evidence/mobile-local-menu-open.png) |
| [同状态原站截图](evidence/desktop-original-initial.png) | [同状态原站截图](evidence/mobile-original-menu-open.png) |

## 复现

按[仓库首页](../../README.md)准备依赖，然后运行 `npm run demo:carousel`。生成的 `out/carousel/` 包含两份整页采集、可直接打开的 `site/index.html`、双画框 `Carousel.orfig` 和本轮报告。退出码 2 表示运行时验收有差异或缺测。

换成其他动态页面时，可以复用浏览器采集和双端比对脚本，为新页面编写对应的[组件](components.cjs)、[交互](controller.js)和[验收场景](scenario.cjs)。组件拆分、双端对照及 README 快速入口的组织参考了 [ai-website-cloner-template](https://github.com/JCodesMore/ai-website-cloner-template)。
