# Bootstrap Carousel 实测

选用 Bootstrap 官方轮播示例，验证同一套采集插件和运行时验收工具换站后的效果。Chrome 扩展在桌面和移动视口分别滚动采集整页。本地按导航、轮播、主题选择器、卡片和图文区块生成 HTML，复用了原站公开的 CSS、图标和内容，独立实现轮播、触屏菜单和主题切换。[原站](https://getbootstrap.com/docs/5.3/examples/carousel/) · [资源授权](NOTICE.txt)

## 这次还原到了什么程度

2026-12-03 使用 Chrome 158 对线上原站和本地复刻执行同一组输入，比较文字、计算样式、关键元素边界、整页高度和交互状态。移动端使用 Chrome 触屏模拟。

| 视口 | 检查结果 | 已实际操作 | 最大几何差 |
| --- | --- | --- | --- |
| 桌面 1440 × 900 | 10/10 | 按钮悬停变色、停留 5.4 秒暂停轮播、移出恢复、点击箭头、键盘切页、切换主题、双向滚动和抵达页尾 | < 0.001 CSS px |
| 移动 390 × 844 | 8/8 | 触摸展开与收起菜单、横滑切页、切换主题、上下滑动和抵达页尾 | 0 CSS px |

两端的原站和复刻整页高度分别为 3208 和 4070 CSS px。点击下一张后，连续五帧的横向位移在两边均向左增长。手机首次上滑，原站移动 407 px、本地 748 px；惯性距离保留为观测值。滚至同一边界后，两边的滚动位置均为 3226 px，页脚也处于同一位置。完整 JSON 保留了双方的数据、样式、截图文件名和每项断言。[逐状态运行时报告](evidence/responsive-runtime.json)

桌面和移动端的设计包分别包含 42 和 46 个文字图层，已核对包内画框尺寸、图层和图像资源。本轮验证到设计包生成，尚未在 Figma 编辑器中回读。本案例覆盖有现成 CSS 的组件式页面；对 WebGL、不同浏览器和实体手机需要另外实测。

| 桌面首屏 | 手机菜单展开 |
| --- | --- |
| [![桌面复刻首屏](evidence/desktop-local-initial.png)](evidence/desktop-local-initial.png) | [![移动复刻菜单展开](evidence/mobile-local-menu-open.png)](evidence/mobile-local-menu-open.png) |
| [同状态原站截图](evidence/desktop-original-initial.png) | [同状态原站截图](evidence/mobile-original-menu-open.png) |

## 复现

按[仓库首页](../../README.md)准备依赖，然后运行 `npm run demo:carousel`。生成的 `out/carousel/` 包含两份整页采集、可直接打开的 `site/index.html`、双画框 `Carousel.orfig` 和本轮报告。退出码 2 表示运行时验收有差异或缺测。

换成其他动态页面时，可以复用浏览器采集和双端比对脚本，为新页面编写对应的[组件](components.cjs)、[交互](controller.js)和[验收场景](scenario.cjs)。组件拆分、双端对照及 README 快速入口的组织参考了 [ai-website-cloner-template](https://github.com/JCodesMore/ai-website-cloner-template)。
