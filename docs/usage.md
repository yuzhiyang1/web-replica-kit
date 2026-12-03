# Web Replica Kit 使用手册

用自己的 Chrome 扩展采集网页，在 Figma 中生成可编辑的文字和画框，再用浏览器运行时数据验收复刻效果。仓库包含两个本地插件、一份通用 Agent Skill，以及可直接通过 Node.js CLI 运行的 OpenRouter 桌面示例。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 把一个网页区块放进 Figma | 下面的「第一次使用」，只需 Chrome 和 Figma 桌面端 |
| 复刻整个首页及公开一级页面 | 「运行 OpenRouter 示例」，需要 Node.js 20+、npm、Python 3 和桌面 Chrome |
| 确认字体、布局或 3D 动效是否还原 | 「运行时验收」，在相同视口、主题和交互状态下比较 |
| 交给 Agent 操作 | 按文末的「接入任意 Agent」读取 Skill 或直接调用 CLI |

## 第一次使用：把网页区块导入 Figma

1. 运行 `git clone https://github.com/yuzhiyang1/web-replica-kit.git`，然后进入 `web-replica-kit` 目录。
2. 在 Chrome 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择仓库的 `chrome/` 目录。
3. 在 **Figma 桌面端**打开一个 Design 文件，从 **Plugins → Development → Import plugin from manifest…** 选择仓库的 `figma/manifest.json`。
4. 在 Chrome 打开有权采集的网页，将目标区块完整滚入视口。点击「Web Replica Kit · 网页设计采集」，输入能命中该区块的 CSS 选择器，例如 `main section`，再点「采集当前可见区域」，保存 `web-design.capture.json`。
5. 回到 Figma 运行开发插件「Web Replica Kit · 网页设计导入」，选择刚保存的 JSON。选中新画框，可通过「导出选中画框或分区的验收数据」下载 `figma-inspection.json`，检查尺寸、图层和实际字体。

区块采集保留可编辑文字、底色和边框，Canvas/WebGL 在设计稿里显示为静态图层。「滚动并采集整页」生成的是另一种 JSON，需要先转为下面的整页设计包。

## 运行 OpenRouter 示例

以下命令使用 PowerShell，从仓库根目录运行。首次安装浏览器后续可复用。其他终端可直接将示例中的 `$out` 和 `$graphics` 替换为路径 `out/openrouter` 和 `out/openrouter/graphics-source`。复刻与验收脚本均可用参数数组调用。

```powershell
npm ci
npx playwright install chromium --no-shell
$out = Join-Path $PWD 'out/openrouter'
node scripts/discover.cjs $out
node scripts/full-capture.cjs $out
node scripts/full-build.cjs $out
```

脚本从首页导航和站点地图发现公开入口，滚动窗口及内层列表，并把图片、字体和生成的网页存入 `out/openrouter/`。采集可续跑。若只想处理一次手动整页采集，可从空输出目录开始，用 `node scripts/add-capture.cjs <整页JSON路径> $out` 代替上面的发现和自动采集，再运行构建。

**启动预览。** 在第二个终端进入相同的仓库根目录，运行以下命令并保持服务开启。接下来的脚本在第一个终端运行。

```powershell
python -m http.server 8788 --bind 127.0.0.1 --directory ./out/openrouter/site
```

打开 [本地首页](http://127.0.0.1:8788/)。如果改用其他端口，在第一个终端设置 `$env:REPLICA_ORIGIN` 为相应地址。

### 还原首页 WebGL

需要高保真的 3D 标志时，在生成 Figma 静态稿之前执行这一段。采集工具会在 Chrome 中触发标志交互，让懒加载的材质和网格脚本实际执行。适配器将扩展导出的源码与网络响应逐一核对 SHA-256。

```powershell
$graphics = Join-Path $out 'graphics-source'
node scripts/pilot.cjs visual $graphics
node scripts/trace-galaxy.cjs $graphics (Join-Path $graphics 'visual-sources.json')
node scripts/build-galaxy.cjs $graphics (Join-Path $out 'site')
```

上游发布新版脚本导致散列变化时，重新检查材质、轨道与渲染入口，再更新 `scripts/build-galaxy.cjs` 的适配。仓库提供采集和构建工具，示例所需的原站脚本、素材与字体由本地运行时获取。

### 生成并导入整页设计包

```powershell
node scripts/full-calibrate.cjs $out
node scripts/full-figma.cjs $out
node scripts/pack-figma.cjs $out
```

在「Web Replica Kit · 网页设计导入」中打开 `out/openrouter/OpenRouter.orfig`。Figma 会在分区内创建画框，超过 24,000 px 的页面按段导入。首页主要文字及其他页面标题可编辑，复杂视觉由本轮本地页面分块渲染。

要验收此次导入，在 Figma 图层面板选中整个 **OpenRouter · 全页采集** 分区，在插件中填入当前设计文件的链接，点击导出验收数据。将下载的 **figma-receipt.json** 放进 `out/openrouter/`。选中单个画框时导出的是单画框回执。

## 运行时验收

完整 OpenRouter 案例按以下顺序运行。布局探针在 1440 × 900 深色桌面视口依次将原站和本地页置前，比较标题文本、字体、颜色、位置、尺寸与页面高度，几何容差为 4 px。交互探针实际执行逐段滚动、导航搜索、FAQ 展开收起和模型筛选。

```powershell
$env:HEADED_QA = '1'
$env:QA_CHANNEL = 'chrome'
node scripts/full-verify.cjs $out
node scripts/full-interactions.cjs $out
node scripts/verify-galaxy.cjs $out
node scripts/accept.cjs $out --webgl --figma
node scripts/full-report.cjs $out
```

| 结果 | 如何使用 |
| --- | --- |
| `final-acceptance.json` | 最终结论与证据路径。汇总命令退出码 0 表示全部通过，2 表示有差异或未验证。仅验网页时省略 `--figma`。 |
| `checks/*.json`、`interactions.json` | 找到有差异的路由、标题或交互。修复后可用 `node scripts/full-verify.cjs $out /pricing` 只重测定价页，再重新汇总。 |
| `site/_review/galaxy-runtime.json` | 对照两边实际使用的 GPU 着色器、材质参数、网格、拖动响应与轨迹采样。 |
| [逐页验收目录](http://127.0.0.1:8788/_review/) | 导入 Figma 并保存整站回执后，`full-report.cjs` 生成带原站、复刻页和 Figma 画框链接的目录。 |

## 接入任意 Agent

**支持 Agent Skills 的客户端**可以将仓库克隆到技能目录下，安装文件夹取名 `web-replica-kit`，与 `SKILL.md` 声明的技能名一致。如果已经安装过 `web-to-figma`，请更新仓库内容，并将原安装文件夹改名为 `web-replica-kit`。根目录的 `SKILL.md` 包含适用场景、环境要求和操作步骤。插件与脚本使用相对路径，安装时请保留同级目录。[Agent Skills 规范](https://agentskills.io/specification)

**有终端或进程执行能力的 Agent** 可以将仓库作为普通项目打开，读取 `SKILL.md`，按 README 执行命令。自建 Agent 也可以设置工作目录为仓库根目录，运行程序 `node`，按数组传参，例如 `["scripts/accept.cjs", "out/openrouter", "--webgl"]`，然后读取退出码和输出目录中的 `final-acceptance.json`。只有文本对话能力的客户端需要由本地执行器或使用者代运行命令；Figma 导入需要桌面端操作。

可将这段任务说明直接发给 Agent：

> 读取本仓库的 SKILL.md，按 README 从零采集并复刻 OpenRouter 首页和公开一级页面。使用我提供的 Figma 文件，实际触发首页 WebGL 标志。最后用 Chrome 比较布局、材质与轨迹，交付本地预览和验收报告。

Chrome 区块采集和 Figma 导入也可以用于其他网页。自动路由发现、模型筛选、首页 WebGL 和整站验收脚本按 OpenRouter 实现；接入其他网站时，先替换对应的路由、DOM 选择器和交互探针。完整的执行顺序与验收规则见 [SKILL.md](../SKILL.md)。
