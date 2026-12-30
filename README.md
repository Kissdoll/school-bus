# 校途 · 校车接送任务管理系统

[在线体验管理端](https://kissdoll.github.io/school-bus/) · [在线体验司机端](https://kissdoll.github.io/school-bus/?driver=1)

GitHub Pages 版打开后自动进入示例账号。用同一浏览器的两个标签页分别打开管理端和司机端，司机选择「模拟扫码认定」后确认班次，再选择「模拟发车」。在管理端「运行监控」查看车辆位置，在「偏离告警」查看偏离与恢复。数据仅保存在当前浏览器，按北京时间每天重新生成。司机端问答使用本地规则，演示数据请勿填写真实个人信息。

在 Windows 上双击 **启动校途.cmd**。首次运行会检查依赖和前端构建，服务启动后打开管理端。保留服务窗口，按 Ctrl+C 停止。默认用 Node.js 24 的内置 SQLite，首启自动建表并导入虚构班次。应用需要联网加载街道底图和调用大模型。

| 入口 | 账号 | 演示密码 |
| --- | --- | --- |
| [调度中心](http://127.0.0.1:4280/) | admin | Bus@2027 |
| [司机网页](http://127.0.0.1:4280/driver) | driver1  周明远 | Bus@2027 |
| 同上 | driver2  林晓峰、driver3  陈建国 | Bus@2027 |

### 用一台电脑跑完一趟车

1. 管理员打开「校车管理」，下载鄂A·X1028 的车码。进入「任务调度」，可直接使用已分派的东湖晨光线早班，或选周明远、这辆车和东湖晨光线，新建一个空闲时段的班次并确认分派。
2. 从左下角打开「司机端预览」，选周明远。点「扫码认定」后选择下载的二维码图片，核对时间并确认班次。浏览器可拒绝摄像头权限后选图。若任务已认定，直接打开对应卡片。
3. 点击「模拟发车」。保持司机详情在前台。约 26 秒内演示正常、持续偏离、恢复和到站。管理员在「运行监控」选择鄂A·X1028，或在「偏离告警」点击对应任务。监控每 5 秒刷新一次。
4. 司机点「结束任务并签名」，用鼠标或触摸书写，确认提交。管理端打开任务详情查看时间线、完成凭证、回放和告警点。数据分析可按班次日期、司机、车辆和路线过滤。
5. 在司机「AI 查询」询问“今天完成了哪些任务？”。切换到林晓峰再提问，核对结果只包含各自的班次。模型不可用时可以返回「任务」按日期、状态和路线筛选。

### 在手机上使用

- 在 HBuilderX 打开 **driver** 文件夹。使用支持 ARM64 的 Android 手机，开启 USB 调试并授权，运行到 Android 标准基座。此工程使用 uni-app x 蒸汽模式、TypeScript 与原生扫码、定位和振动模块。若标准基座缺少所选模块，请使用包含 manifest 中模块的自定义基座。
- USB 联调可在已安装 adb 的终端执行 `adb reverse tcp:4280 tcp:4280`，手机登录页保留 `http://127.0.0.1:4280`。如有多个设备，用 `adb -s 设备编号 reverse tcp:4280 tcp:4280`。
- 局域网联调时复制 `.env.example` 为 `.env`，将 HOST 改为 `0.0.0.0`，重启服务。电脑和手机连接同一网络。在手机登录页输入 `http://电脑的局域网IPv4地址:4280`。可以先在手机浏览器打开该地址下的 `/api/health` 检查连通性。
- 司机登录后从原生班次列表进入任务。原生页面负责登录、列表、扫码、系统定位和振动，内嵌的移动工作台负责地图、签名、AI 对话与上报。电脑端由同一个服务提供移动页面。电脑浏览器可用 localhost 测试相机和定位，普通局域网 HTTP 页面可能受浏览器权限限制。
- 真实发车前先申请定位并取得首个定位点。仅在运行详情前台进行持续采样，离开或重启后重新进入并点「开启 GPS 定位」。被拒绝时请在系统设置中授权。真实设备上应复核扫码、首个定位点、连续采样、触摸签名与振动。

### 运行与维护

在项目根目录使用 PowerShell。开发验证环境为 Node.js 24.15、npm 11、HBuilderX 5.38 和 Edge。依赖的精确版本见 package-lock.json。

```powershell
npm.cmd ci
npm.cmd run check
npm.cmd test
npm.cmd run build
npm.cmd run test:ui
npm.cmd start
```

- 开发时分别运行 `npm.cmd run api` 和 `npm.cmd run dev`，后者使用 Vite，代理默认端口 4280。修改前端后执行 `npm.cmd run build` 更新启动脚本使用的静态资源。后端修改需要重启。
- 单元与接口测试使用内存数据库。UI 测试需要本机 Edge 和已构建前端，启动独立临时端口，读取真实车码图片，验证告警、恢复、签名与回放。测试截图写到 data/trip.png 和 data/mobile-final.png。
- 演示库为 data/demo.sqlite。班次日期按首次初始化当日生成。需要从当天重新演示时，先停止服务，再运行 `npm.cmd run reset:demo`，这会清空并重建演示库、更新车码和会话。重新登录并下载新车码。
- 设置 `DEMO=false` 和至少 8 位的 `ADMIN_PASSWORD` 可使用单独的 data/bus.sqlite，第一次启动仅初始化管理员 admin，关闭演示登录与模拟采样。会话有效期 12 小时。
- 大模型配置支持系统环境变量 DASHSCOPE_API_KEY 或服务端 .env 中的 LLM_API_KEY。默认模型 qwen-plus，可通过 LLM_BASE_URL 和 LLM_MODEL 接入兼容 Chat Completions 工具调用的端点。密钥只在服务进程读取。日志只打印日期范围、状态和命中数量。
- 每条路线可独立设置偏离阈值，任务分派时会保存路线快照。默认连续 3 个有效点超过阈值触发报警。连续 3 个有效点回到恢复距离以内结束报警，恢复距离取 BACK_METERS 与路线阈值一半中的较小值。Leaflet 使用 OpenStreetMap France 的 HOT 底图，断网时仍可显示已载入的路线和轨迹。

### 代码导航

| 模块 | 位置 | 关键逻辑 |
| --- | --- | --- |
| 身份与数据 | server/app.ts、store.ts、seed.ts | 口令加盐哈希，服务端校验会话，按司机筛选，SQLite 迁移和初始数据 |
| 排班与执行 | server/service.ts | 时段冲突、认定条件、带状态的事务更新、签名与告警 |
| 数据和地理计算 | shared/model.ts | 类型、北京时间、点到线段距离、手写轨迹校验、模拟路径 |
| PC | admin/src/Admin.vue、Catalog.vue、Trip.vue、Reports.vue | 车队管理、调度、增量监控、回放与统计 |
| 司机 | driver/pages、admin/src/Driver.vue | 原生登录及硬件调用、移动操作流程、断网队列 |
| 地图与签名 | admin/src/BusMap.vue、InkPad.vue | 路线点选、站点与轨迹图层、归一化笔迹 |
| AI | server/agent.ts | 模型选择只读工具，按当前司机查询，生成摘要，返回真实任务卡片 |

接口与状态约束见 [开发速查](docs/接口与流程.md)。

### 驾车路线与偏离告警

路线管理按站点和途经点的顺序规划，编辑时可重新规划。计划路线随任务保存，偏离距离按任务保存的道路路径计算。告警峰值达到当时阈值的两倍时标为严重偏离。车辆归队和管理员完结处置分别记录。

本地路网 `server/wuhan-roads.json` 覆盖武汉示例区域（北纬 30.51–30.57、东经 114.33–114.40）。道路数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。文件包含道路节点、方向和道路权重。区域外或本地无法连通时，后端会将按顺序排列的经纬度发送到 [OSRM 驾车规划服务](https://routing.openstreetmap.de/)，可用环境变量 `ROUTER_URL` 指定兼容服务。在线规划失败时请调整点位或稍后重新规划。规划结果供调度预览，未考虑实时路况和校车专项通行限制。

### GitHub Pages 预览构建

执行 `npm ci` 和 `npm run build:pages`，将 `pages-dist/` 里的静态文件和空文件 `.nojekyll` 发布到 `gh-pages` 分支根目录。项目子路径在 `admin/vite.config.ts` 里设置。GitHub Pages 发布源是该分支，单独推送 main 时需要重新构建和发布。

预览构建使用 `admin/pages/platform.ts` 的浏览器 SQLite 和本地示例数据，正常构建使用 `server/platform.ts` 的 Node.js SQLite。服务器部署包需包含 `server/platform.ts`。演示版的管理端和司机端在同一浏览器内通过 IndexedDB 同步。
