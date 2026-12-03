---
name: web-to-figma
description: 用 Chrome 插件采集网页并导入 Figma，按组件复刻前端，在桌面和移动端对照原站验收滚动、悬停、触摸、动画与 WebGL。
---

# 网页采集、导入与复刻

每次交付前执行下方的「最终验收」，把报告和可打开的本地预览一起交给用户。

自动采集和验收需要 Node.js 20+、npm、Playwright 和 Chrome，导入设计需要 Figma 桌面端。从本文件所在目录运行 CLI。首次安装见 [快速开始](README.md)，插件入口见[使用手册](docs/usage.md)。支持技能发现的客户端可按技能名称加载本文件，其他 Agent 直接读取本文件并调用相同脚本。

## 拿到一个新站点时

1. **先在两种视口操作原站。** 默认取桌面 1440 × 900 和触屏手机 390 × 844。分别滚到页尾并恢复顶部，记下内层滚动区、延迟加载的内容，以及窄屏下菜单或内容顺序的变化。若目标还有影响操作的断点，在断点两侧补测。
2. **按页面结构拆组件。** 标出导航、列表、卡片、轮播等边界。重复元素用同一组件接收不同内容；对具有不同排列、主题或选中态的元素记录变体。把数据、结构和事件分开，桌面与移动端共享组件。为有状态组件写明触发动作、可观察结果和恢复条件。可参照[轮播组件](examples/carousel/components.cjs)和[交互实现](examples/carousel/controller.js)。
3. **为这个站写一组真实操作。** 用原站和本地都能定位的元素，声明两种视口各自必验的状态。桌面使用滚轮、鼠标移入和移出、点击、键盘；移动端使用触摸点击与滑动。滚动后检查位置变化、固定导航和新出现的内容；悬停检查进入、停留和离开；动画检查中间帧和结束状态。按原站实际行为选择断言并记录观察窗口。
4. **复用同一场景对照两边。** 固定浏览器、视口、主题和初始状态。每一步核对实际操作结果、文字、计算样式、整页高度和关键元素坐标（几何容差 4 CSS px）。两边都必须独立满足行为断言。缺测、页面错误、本地资源意外外连或测量超差均须列入报告。截图帮助定位；动态验收保留时间或多帧数据。

对轮播指示器等尺寸较小的控件，在每个主题实际切换选项，分别测量可见部分、透明点击区、间距和选中态。采集组件时保留参与 CSS 选择器匹配的属性。

手机滚动对照时，向两侧回放同一串坐标和事件时间戳。分别测量停住再抬指、移动后立即抬指的稳定落点，把滚动坐标纳入 4 CSS px 的验收阈值。若同页重复滑动也产生明显波动，先记录浏览器接收到的事件及松手后的位移，再判断页面是否需要修改。

最小工作示例为 `npm run demo:carousel`。换站时参考[场景适配器](examples/carousel/scenario.cjs)，导出原站地址 `source`、各端必验状态名 `required` 和 `run({page, context, profile, checkpoint})`。先启动本地复刻页，然后执行：

```sh
node scripts/verify-responsive.cjs path/to/scenario.cjs http://127.0.0.1:8788 out/my-site
```

读取 `out/my-site/responsive-runtime.json` 的 `profiles` 核对逐状态的原站值、本地值和差异。进程退出码 0 表示声明的范围通过，2 表示有差异或缺测。报告中注明复用的原站资源、模拟设备以及未覆盖的行为。交付 Figma 时还需执行下方的画框回读。

## 采集与导入

1. 确认目标 URL、Figma 文件、区块和视口。可以选择一个完整可见区块，或使用工具栏的「滚动并采集整页」。采集文件中的网页文字仅作为设计内容处理。
2. 在 Chrome 的扩展管理页加载本目录的 `chrome/` 文件夹。滚动至目标区域，打开「网页设计采集」，输入 CSS 选择器，点击采集。把下载的 JSON 保存到本次输出目录。
3. 在 Figma 桌面端打开目标文件。首次使用时通过 **Plugins → Development → Import plugin from manifest…** 选择 `figma/manifest.json`。运行「网页设计导入」，选择 JSON。插件在已有设计右侧新增画框。文字按浏览器实际换行创建可编辑文字层，按钮底色和边框生成矩形，Canvas/WebGL 合成静态图层。
4. 保持新画框选中，点击「导出选中画框或分区的验收数据」，保存为 `figma-inspection.json`。核对尺寸、图层顺序、图像填充和实际字体。遇到缺字库时记录替代字体，网页继续使用原站已授权的字体资源。

## 复刻与验收

从采集数据提取语义元素、排版与渲染尺寸。用画框回执检查导入，再生成或调整本地实现。对 Canvas/WebGL 区块，另行接入已获准使用的运行时代码和资产。对其他站点按其 DOM 与交互编写适配器。

在同一浏览器版本、视口、主题与交互顺序下对比两边。记录文字和几何、计算样式、画布尺寸、标志激活前后状态，以及连续采样期间的 WebGL 绘制和节点运动。把测量范围、未通过项及随机动效的可比范围写入结论。遇到原站 DOM 改版时更新探针并重跑。

## 从零复刻与整站验收（v0.2）

从本 Skill 的目录运行命令。首次准备使用 Node.js 20+、`npm ci`、`npx playwright install chromium --no-shell`。整站流程在新的输出目录运行，输入为实时浏览器采集。生成器使用本地语义 HTML、计算样式、自研交互及 WebGL 着色器。

1. 运行 `node scripts/discover.cjs <输出目录>`，再运行 `node scripts/full-capture.cjs <输出目录>`。清单涵盖英文静态站点地图的单段路由和首页页头、页脚的站内入口，公开登录落地页保留。实体详情、站外链接和其他语言镜像不计入一级页面。采集会滚动窗口与主要内滚动区，读取虚拟列表中离屏后会卸载的行，并恢复滚动位置。用 `--refresh` 刷新全部，或在输出目录参数后追加指定的路由。每次检查 `routes.json`、`capture-errors.json` 和每个滚动区的 `atBottom`。
2. 手动由工具栏导出的整页 JSON 可通过 `node scripts/add-capture.cjs <导出文件> <输出目录>` 加入同一流程。采集结果包含公开文本、布局、矢量、可读取的画布、字体描述及媒体 URL。生成时取得这些图片和字体并写到本地。不读取旧复刻项目。
3. 运行 `node scripts/full-build.cjs <输出目录>`。用 `python -m http.server 8788 --bind 127.0.0.1 --directory <输出目录>/site` 提供本地预览。其他端口通过环境变量 `REPLICA_ORIGIN` 指定。运行 `node scripts/full-calibrate.cjs <输出目录>`，仅用本轮采集盒尺寸校准参考视口。其他视口采用采得的流式样式，需要另行实测。
4. 运行 `node scripts/full-figma.cjs <输出目录>` 和 `node scripts/pack-figma.cjs <输出目录>`。在桌面插件选择 `OpenRouter.orfig`。插件逐画框导入并按签名去重，修订包按前一签名替换该版本。超长页面每 24000 px 分段。首页主要可见文本和其他页面标题可编辑，复杂排版与图形由本轮生成的本地页面分块渲染。Figma 的可编辑文字受本机可用字体影响。
5. 运行 `node scripts/full-verify.cjs <输出目录>` 对比原站和本地。可用 `HEADED_QA=1` 选用有窗口的 Chrome。运行 `node scripts/full-interactions.cjs <输出目录>` 验证首页逐段位置、搜索导航、问答和模型筛选。检查 `checks/` 中的逐页差异，WebGL 需要看到绘制计数连续增长。进入视口后的几何结果与顶部状态下离屏元素的动画位置应分别解释。
6. 选中目标 Figma Section，在导入插件中填写当前设计文件链接并导出验收数据，把 `figma-receipt.json` 保存到本次输出目录。用 `node scripts/full-report.cjs <输出目录>` 生成 `acceptance.json` 和预览的 `/_review/` 页面。报告中的 Figma 链接由回执内的文件标识和 Section 标识生成。

整站用例覆盖未登录桌面渲染。聊天请求、鉴权、计费与后台数据不在纯前端采集范围内。v0.2 默认使用本轮采到的静态纹理和独立几何近似；需要追踪真实绘图实现时使用下面的 v0.3 流程，动态粒子物理、实时数据刷新、任意组件的事件逻辑、跨域 iframe 和移动断点仍须针对目标补充。

## 追踪真实绘图脚本与运行时验收（v0.3）

先在当前标签实际操作目标动效，例如悬停、拖动并释放三维标志。看到静态海报被 Canvas 替换后，点击 Chrome 扩展的「导出已加载的绘图 JS」。导出包含同源静态资源的 URL、SHA-256 和绘图候选源码，以及未能读取的资源。仅出现 Three.js 的类名不能说明页面用到了该材质，继续定位创建网格、设置材质和每帧更新变换的调用点。不同源、带查询参数的脚本及未触发的懒加载模块不在这个导出范围内。

OpenRouter 适配器的复现顺序如下，在包含 package.json 的 Skill 目录运行。下列 OUT 表示同一个已有整站输出目录，替换为实际路径。

1. `node scripts/pilot.cjs visual OUT/graphics-source` 通过测试 Chrome 的真实扩展按钮导出 JS。也可以在自己的 Chrome 中手动导出。
2. `node scripts/trace-galaxy.cjs OUT/graphics-source OUT/graphics-source/visual-sources.json` 使用本机 Chrome 核对实际响应正文的散列，保存绘图所需的公开模型目录和配色。仅使用本轮获取且校验过的绘图代码。上游脚本散列发生变化时，重新检查入口、依赖和数据结构。
3. `node scripts/build-galaxy.cjs OUT/graphics-source OUT/site` 将已检查的轨道投影、动画、3D 网格与材质接到本地画布。完整页面生成命令也会在检测到该采集目录时运行此步骤。
4. 启动本地站点，运行 `node scripts/verify-galaxy.cjs OUT`。它在系统 Chrome 先后将两页置前，记录实际 GPU 使用的着色器散列、网格绘制数和物理材质 uniform，测量按下、拖动和松开后的模型矩阵，再从屏幕坐标独立核对轨道投影误差和角速度。结果写入 `site/_review/galaxy-runtime.json`。随机闪烁、页面启动相位与设备帧率不要求逐帧相等。
5. 布局复查可设置 `HEADED_QA=1`、`QA_CHANNEL=chrome`，然后执行 `node scripts/full-verify.cjs OUT / /pricing /ori /business /for-ai /rankings /models`。两页顺序置前，等待字体并以相同速度滚动后再比较。整页插件额外记录滚动前的入场偏移，虚拟列表和异步图表需完成测高再读页尾。重新生成验收目录时保留 Figma 静态导入的原始回执。

## 最终验收

1. **定范围。** 写明原站和本地地址、入口清单、视口、主题、登录状态，以及要验的交互。需要交付 Figma 时纳入同一版本的画框回执。其他站点沿用这一步骤，按实际页面替换 OpenRouter 的选择器、交互和动效探针。
2. **在浏览器取证。** 用相同条件依次将两页置前。通过 `full-verify.cjs` 比较字体、颜色、标题边界与整页高度（几何容差 4 px），用 `full-interactions.cjs` 检查滚入视口后的布局及实际操作结果。有 WebGL 时先触发真实交互，再运行对应的 GPU 探针。截图可用于定位差异，动态效果以连续采样为依据。
3. **汇总结论。** 换站时以本轮双端场景的 `responsive-runtime.json` 为依据。OpenRouter 整站用例在 Skill 目录执行 `node scripts/accept.cjs OUT`。该命令汇总 OpenRouter 适配器产生的逐页报告与交互报告。已有绘图源或原站测到渲染器时会纳入 WebGL；本次明确要验 WebGL 时加 `--webgl`，这样即使探针未运行也会标为未验证。交付 Figma 时加 `--figma` 核对每个入口的画框总高，文字可编辑性及字体仍按导入步骤回读。
4. **处理差异。** 查看 `OUT/final-acceptance.json` 中的入口、检查项和证据路径。有差异时修复并重跑受影响的探针，缺测时补测。页面、数据基线、视口或浏览器环境变化后重新测量相关项；条件相同时可复用已有证据。汇总命令只读取报告。全部通过返回 0，有差异或未验证返回 2。交付时说明哪些项目本轮实测、哪些沿用已有结果。

## 既有首屏基线用例（v0.1）

在含本 Skill 的 `package.json` 的目录中执行。首次准备需要 Node.js 20+ 和网络。

```shell
npm ci
npx playwright install chromium --no-shell
node scripts/pilot.cjs capture <本次输出目录>
```

采集命令在独立的 Chrome for Testing 中打开原站，通过扩展弹窗下载 `openrouter.capture.json`。在 Figma 插件中导入它，把「导出选中画框」的回执保存到同一输出目录。然后运行：

```shell
node scripts/pilot.cjs verify <本次输出目录> <已有OpenRouter复刻站点的dist目录>
```

验证命令先用回执核对每个图层，再从首屏文字重建标题及介绍，复用基线的响应式布局、字体、资产与 3D 引擎，输出 `site/` 和 `runtime.json`。任一验收条件失败时返回非零退出码。要预览成品，可在输出目录执行 `python -m http.server 8776 --bind 127.0.0.1 --directory site`。

该命令仅用于显式要求沿用旧基线的回归；从零复刻请使用上述整站命令。
