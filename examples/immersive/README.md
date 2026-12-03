# 沉浸式首页实测

本次用 Chrome 扩展采集 Bruno Simon 和 Lusion，分别测试游戏式场景与滚动型 3D 首页。两例直接在浏览器验收，省略了 Figma 导入。[Bruno 原站](https://bruno-simon.com/) · [Lusion 原站](https://lusion.co/)

| 入口 | 本地交付 | 验收范围 |
| --- | --- | --- |
| Bruno Simon | 原创场景 Salt Basin，可驾驶、转向、跳跃、打开地图 | 原站与本地都要完成真实输入、持续绘制、车辆移动和地图开启；分别测桌面和模拟触屏 |
| Lusion | 使用获准资源的本地首页，沿用原站生产 HTML、CSS、JS、模型及纹理 | 屏蔽外网后检查实际绘制、首屏布局、菜单命中、滚动位移、作品区与页脚 |
| 滚动机制对照 | 采用独立素材的 Vela / Motion | 测自写滚动处理能否复现原站位移，独立于使用原资源的测试 |

## 本地运行

从仓库根目录执行 `npm ci` 与 `npx playwright install chromium --no-shell`。双端对照另需桌面 Chrome。

**驾驶与滚动样例**：运行 `npm run demo:immersive`，打开 [Salt Basin](http://127.0.0.1:8791/drive.html) 或 [Vela / Motion](http://127.0.0.1:8791/studio.html)。方向键或触屏拖动驾驶，M 键或 Map 按钮打开地图。复测驾驶时，在另一个终端运行：

```sh
node examples/immersive/verify.cjs drive desktop out/immersive
node examples/immersive/verify.cjs drive mobile out/immersive
```

把 `drive` 换成 `studio` 即可对照独立素材版与 Lusion 的滚动响应。原站地图坐标以百分比表示，Salt Basin 使用本地世界单位，两者分别验证是否移动。场景地图、模型、碰撞物理、任务及多人服务均未做等价验证。

**Lusion 离线首页**：适用于拥有该界面及素材使用许可的环境。首次运行会从两个视口采集页面，记录网络请求并下载所需静态文件。生成物保留在 `out/lusion`。仓库只发布工具和技术测量。

```sh
npm run capture:lusion
npm run demo:lusion
```

打开[离线首页](http://127.0.0.1:8792/)。保持服务运行，在另一个终端执行：

```sh
node examples/immersive/verify-lusion.cjs desktop
node examples/immersive/verify-lusion.cjs mobile
node examples/immersive/audit-lusion.cjs
```

本地服务只按清单读取文件，可提供媒体范围请求。验收保留回环访问、拦截外网，分别实际打开和关闭菜单、滚入作品与联系区域。输出 `verified-desktop.json`、`verified-mobile.json` 及同状态截图。退出码 2 表示有差异或缺测。项目详情、第三方 Vimeo 完整影片、订阅和联系提交不在离线首页交付范围内。

## 这轮测试发现了什么

- **Lusion 首页重放通过。** 从空目录重新采集得到 110 个条目，逐项与已测版本哈希一致。桌面首屏、菜单、滚动三个状态实际绘制的着色器程序分别为 14、14、16 种，模拟触屏分别为 11、11、13 种。每个状态取 12 个动画帧，核对双方使用的顶点和片元源码组合散列，选定 DOM 元素的最大位置或尺寸误差为 0 CSS px。随机动画相位、每个像素和每一帧耗时不在这些断言内。
- **Bruno 资源清单通过，原游戏视觉复刻未交付。** 桌面和模拟触屏分别实驾后，扩展清单均覆盖网络返回的 22 条 GLB、33 条 KTX、3 条 WASM 路径。旧规则忽略带查询参数的模型；新版移除参数值后按路径计数。Lusion 的桌面网络对照另验证了素材 CDN 上 20 个缓冲文件和 1 张 EXR 纹理。`results.json` 为 Bruno 分别给出 `interactionPass` 和 `visualReplica`。

Salt Basin 的六轮测绘车、测量舱和盐地植被均为原创程序几何。新版按进入驾驶后的参考画面调整了起步区的俯视构图、暮色光照与场景密度。Bruno 原站的车辆造型、地标、关卡布局和美术仍与本地不同，这一例只计入交互机制验证。

一次桌面 Chrome 复查中，原站已进入驾驶状态，1440 × 900 的 WebGPU 画布在约 1.1 秒内提交了 285 次。仓库的绘图 JS 采集函数读到 5 个同源脚本，主包 SHA-256 前缀为 `82dbf4b254df`。浏览器另完成了 22 个 GLB 和 33 个 KTX 路径的请求。该统计只覆盖本次操作；本地驾驶页加载的是独立入口和 Three.js，没有接入这些模型和纹理。

- 初次采集两个站都返回“已到页底”。当时 Lusion 已有 1,216 个节点，但主画布仍为 0 × 0，截图显示加载进度。扩展现在同时记录画布缓冲尺寸与 CSS 尺寸，Skill 要求等到场景就绪和产生连续绘制才验收。
- Bruno 正式站实际使用 WebGPU，公开开发源码中的全局调试对象在生产版不可用。实测先通过正式界面进入驾驶，再读取操作前后地图标记。网页采集包本身无法恢复物理系统或游戏世界。
- Lusion 有独立的平滑滚动和导航入场动画。原站桌面一次 750 px 滚轮输入只产生约 200 px 标题位移。固定等待曾在桌面测出 4.75 px 的菜单位置差，探针已改为等待命中测试与几何稳定。
- 首屏模型和纹理可以在本机重放。整体运行效果来自沿用获准的原站前端代码；独立素材版是另一个测量对象。驱动、随机物理初始状态和动画相位会影响逐帧画面。

[本轮浏览器测量](results.json) · [采集与验收规则](../../SKILL.md)
