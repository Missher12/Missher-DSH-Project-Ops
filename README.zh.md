# Project Ops

**1.1.7 实测** · 与 v1.1.6 对照，在 1,000 个方案目录中离线读取最近 100 份长文档，从 192.45 毫秒变为 20.95 毫秒，耗时减少 89.1%。 测试平台为 Intel Mac。

**项目文件 1.1.9 支持 DSH 0.4.0-rc.2 和 0.4.1-alpha.1 的标准 Web 会话。**

![Project Ops · 项目工作区（品牌插画）](docs/images/cover-v2.png)

Project Ops 是 DeepSeek Harness 的会话插件 `@missher/dsh-project-ops`。它在会话标题栏放一个入口：按分类查看当前会话已登记的实际文件和当前项目的开发方案；文件用宿主原生右侧预览打开，也可以在访达（Finder）中定位后复制或拖到聊天里发给别人。

[桌面端](https://github.com/Missher12/Missher-DeepseekHarness-Desktop) · [安装说明](INSTALL.md) · [开发任务文档](docs/TASK_DOCUMENTS.md)

## 当前状态

- 1.1.9 修复了 DSH 0.4.1-alpha.1 写入方案和交付记录时的报错。只读工作区会拒绝写入，遇到其他人刚修改的文件也会停止覆盖。
- 宽栏显示文件夹图标和「项目文件」，窄栏只显示文件夹图标。分类按钮随宽度换行，标题显示当前筛选的数量。
- 长列表可分页查看。超过 12 项时可输入关键词筛选。文件按扩展名分组时只需遍历一次。少量追加文件时，插件减少了向 Rust/WASM 传递的历史记录。
- 在 Intel Mac 的隔离环境中，使用本地脚本模型验证两个新版的标准 Web 会话，覆盖方案读写、自动交付、搜索和预览数据。本轮未验证桌面交互、Windows、Apple Silicon 和在线模型。
- alpha.1 默认无界面模式只提供 `run_code`，能读写方案和规划任务。需要插件执行项目脚本时，请使用标准 Web 会话。
- 同一安装包支持 DeepSeek Harness `0.2.2-rc.5`、`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`、`0.4.0-rc.1`、`0.4.0-rc.2` 和 `0.4.1-alpha.1`。插件按宿主提供的接口读取当前会话可用的工具，并沿用宿主的权限检查。
- [下载 1.1.9 安装包及 SHA256SUMS](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v1.1.9) · [兼容性说明](docs/COMPATIBILITY.md)

## 能做什么

- **会话文件**：列出当前会话**已登记的实际文件**（原生 `present` 交付，以及成功的 `write`、`edit`、`str_replace_editor` 修改）。列表来自会话历史记录，可能保留后来被移动或删除的条目；报告 `artifacts[]` 里的文字不算文件登记。
- **自动交付**。没有指定保存位置时，DSH 会使用 `.artifacts/project-ops/` 下的本轮专用目录。正常结束后，直接放在目录里的最终文件会同时出现在聊天和 Project Ops，包括 Python、Shell 生成的文件。自动登记会跳过临时文件、隐藏文件和符号链接。指定其他保存位置时，DSH 在原位置生成并调用原生 `present` 交付。
- **分类浏览**：全部、方案、搜索、Word、Excel、PPT、PDF、图片、音视频、其他，按真实扩展名归类；`方案.docx` 属于 Word，不会被当成开发方案。
- **原生预览**：点文件名交给宿主右侧栏的文件预览打开，不自己渲染文档；能否显示内容由宿主对该格式的支持决定。
- **打开位置**：在访达中显示并选中该文件，随后可复制文件本身或拖到聊天窗口，而不是只拿到一段路径。
- **开发方案**：同一面板里列出当前项目的 `docs/tasks` 任务，以及“方案 / 交付记录”文档入口。

## 快速使用

1. 在目标 profile 安装并加载插件（见[安装说明](INSTALL.md)）。
2. 打开会话，点击标题栏的 **项目文件**或文件夹图标。
3. 用分类筛选文件；点**文件名**打开宿主原生预览。
4. 点同一行的**打开位置**，访达会显示并选中该文件，之后复制文件或拖到聊天即可。
5. 切到「方案」查看开发方案和交付记录。点「查看全部」或「查看结果」进入长列表。
6. 用 `Tab` 移动焦点，用左右方向键切换分类。按 `Esc` 逐层返回，在主面板再按一次即可关闭。

## 文件分类与来源

分类只看扩展名，与文件名里的词语无关：

| 分类 | 扩展名 |
| --- | --- |
| Word | doc、docx、docm、odt、rtf |
| Excel | xls、xlsx、xlsm、xlsb、ods、csv、tsv |
| PPT | ppt、pptx、pptm、odp |
| PDF | pdf |
| 图片 | png、jpg、jpeg、gif、webp、svg、avif、bmp、tif、tiff |
| 音视频 | mp3、wav、m4a、flac、ogg、mp4、mov、webm、mkv、avi |
| 其他 | 其余扩展名，包括源码与文本 |

- 同一绝对路径只保留最新一条记录；不同目录下的同名文件分别保留，并在名字冲突时额外显示一行目录。
- 列表随会话文件记录更新，重载后由宿主历史恢复；最多保留最近 1000 个不同路径，达到上限会提示。
- 文件索引不可用与“暂无文件”是两种状态，分别提示，不会把缺少能力说成没有文件。

## 搜索记录

新增的**搜索**页签记录本会话的原生搜索结果；它与交付文件相互独立，不会把搜索命中变成新的交付：

- 来源：`glob` 的 `meta.paths`、`grep` 的 `meta.files[].path`、`web_search` 的 `meta.sources[]`（标题 + http(s) 链接），`statusCode` 为 2xx 的成功 `web_fetch`（`meta.url`，显示在**已打开网页**），以及 `session_search`/`session_event_search` 的 `query` 参数。
- 只保存结构化元数据：不保存 grep 命中行、网页摘要或正文，也不从自由文本反推路径。
- 本地命中可打开原生预览和“打开位置”；网页来源是普通 http(s) 链接。同一次调用内去重；相对命中按工具当时的 `working-directory/change` 解析，没有已知绝对工作目录的相对命中直接省略，不生成错误的可点击路径。
- 失败的调用显示为失败，不产生命中；零命中搜索保留；宿主截断（`truncated`/`total`）与插件自身限额（50 次搜索、每次 100 个路径和 50 个来源）都会明确提示未完整展示。
- 记录按会话隔离。旧宿主没有该投影时显示“此宿主无搜索记录”；回放只补齐宿主仍保留的原生事件（checkpoint/窗口），不会重新执行搜索。`session_search`/`session_event_search` 在本宿主没有结构化结果元数据，因此只记录查询词（显示“结果见会话”），不解析也不搬运会话正文。

## 方案与交付记录

- Agent 在有一定规模的开发任务开始时维护 `docs/tasks/<日期>-<slug>-<身份摘要>/PLAN.md`，按进展续写；完成交付检查后写 `READY.md`。普通问答和极小修改不强制生成。
- 任务行用四种短状态区分：交付关联当前方案、方案已更新、记录待核对、方案进行中。**“交付关联当前方案”只表示记录与当前方案修订一致，不代表验收通过、发布或安装。**
- 文档入口打开宿主原生预览；未生成的入口禁用并在提示里说明原因；从方案区打开文件后面板自动收起。

## 预览、打开位置与失效文件

- 点文件名先经宿主文件系统确认该路径仍可访问，再打开原生预览；文件被移动、删除或权限拒绝时在行内显示错误。是否渲染出内容由宿主对该格式的支持决定，不保证每份文件都有内容预览。
- “打开位置”走宿主原生的会话文件定位动作（`session/openWorkspacePath` 的 `reveal`）；macOS 上由宿主执行 `open -R`，直接在访达中选中文件。插件不拼接 shell 命令、不新建服务。
- 文件移动或删除后，行仍会保留（历史事实）；点击预览或打开位置会得到简短错误提示，用户可以据此重新交付文件。
- 宿主缺少文件索引、原生预览或桌面定位能力时，只关闭对应能力并给出提示，面板与其他入口继续可用，不会整块消失。

## 会话顶部入口

- 入口与宿主标题栏动作一致，使用 `--dsw-*` 主题变量，跟随亮/暗主题。
- 标题行宽度超过 640 px 时显示文件夹图标和**项目文件**。收窄至 640 px 或更窄时保留文件夹图标，点击区域为 32 × 32 px。悬停显示「会话文件、方案与搜索」。
- 按 `Tab` 聚焦入口，`Enter` 打开面板，`Escape` 关闭面板并回到入口。

## 已核验范围

早期的桌面验收使用 **DeepSeek Harness 0.2.1-rc.4 / macOS**：

- 真实的 Word 与 Excel 文件分别归入 Word、Excel 分类，点文件名可打开右侧原生预览；
- 刷新界面后文件仍在列表中；
- 会话标题行收窄到 491px 时，“Project Ops”入口显示为 28px 图标；
- `Tab`、`Enter`、`Escape` 正常，图标态保留 `title` 与 `aria-label`；
- 点“打开位置”后，访达分别选中了 Word 和 Excel 文件。

这是已实测的锚点，不是全部平台、全部 Host 版本或全部模型环境的验收；本轮未覆盖其他平台、旧 Host 及所有模型组合。

## 安装与更新

从当前 main 源码打包、安装、重载与卸载步骤见[安装说明](INSTALL.md)。通过目标桌面匹配的 `dsh plugin --profile <目标profile> add <本地.tgz>` 安装，重载 profile 并**刷新 DSH 页面**后确认插件无加载错误、会话标题栏出现 **项目文件**或文件夹图标。插件管理器的详情页读取包内 `locale/<语言>.json` 的 `meta.detail`，显示简短介绍（`docs/PLUGIN_DETAIL*.md`）；GitHub 的 README 保留详细说明。不要用旧源码的 `lib` 冒充冻结包。

## Rust 核心

Windows 和 macOS 共用包内的 `lib/project-ops.wasm`，日常使用无需安装 Rust。模块只接收本次运算所需的元数据，不直接访问文件、网络或进程。DSH 继续负责权限、文件读取、执行任务与核实回执来源。对已知大小的小文件，快照按原顺序汇总，每批最多读取四个。SHA-256 继续使用 Node 的原生实现。

首次使用时校验模块摘要和接口版本。模块不可用时自动使用 TypeScript 兼容路径。开发者可在单次测试进程中设置 `PROJECT_OPS_FORCE_TS=1` 做对照。现有记录无需迁移，回退时可重新安装上一版插件。

## 开发与检查

已有与源码匹配的模块时，普通构建可直接复用。修改 Rust 后需准备 Rust 1.85 或更高版本、Cargo 和 `wasm32-unknown-unknown` 目标。运行 `rustup target add wasm32-unknown-unknown`、`pnpm run test:rust` 和 `pnpm run build:rust`，再执行下方检查。[Rust 依赖许可](docs/RUST_LICENSES.md)

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm check:ui
```

在 macOS 上请用未启用 hardened runtime 的标准 Node 构建：DSH 自带运行时无法加载 npm 的未签名原生绑定（`mapped file has no cdhash`），标准 Node 可以加载。若原生绑定崩溃，删除 `node_modules` 后重新 `pnpm install --frozen-lockfile`，再 `pnpm build`；构建失败会恢复上一份 `lib`，不会删除。

使用 Node `^22.19.0 || >=24.0.0`。`pnpm test` 覆盖服务端能力、文件投影与客户端渲染；`pnpm check:ui` 校验样式类与界面契约；`pnpm smoke:profile` 在本机隔离的临时 profile 内做安装/调用/卸载检查，它不等于真实模型、Electron 或日常安装验收。

## 历史记录与截图

- 0.4.0 交付记录：[宽宿主兼容与界面修订](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v0.4.0/docs/tasks/2026-10-14-wide-host-compat-5f76a32a7990cb98/READY.md)（含尚未验证项）、[文档能力](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v0.4.0/docs/tasks/2026-10-12-task-documents-44fc988/READY.md)。
- 下方截图与上述记录都是 **0.4.0 时期的历史界面**，未包含本轮的文件分类、打开位置和精简文案，不代表当前 main 源码界面，也不构成发布或安装验收。

![Project Ops 任务面板（0.4.0 历史截图）](docs/images/task-panel-0.4.0.jpg)

![点击“方案”打开 PLAN.md（0.4.0 历史截图）](docs/images/plan-preview-0.4.0.jpg)

## 工具

服务端工具：`missher_project_ops_task_list`、`task_plan`、`task_run`、`task_collect`、`verification_gate`、`capability_search`、`doctor`、`document_read`、`document_write`（均带 `missher_project_ops_` 前缀）。执行仍交给 Agent 可见的原生 shell / Jobs，插件不接受任意命令、不替代审批、沙箱或调度器；验证门复核回执与源码快照，未知证据不能判成功；不会自动推 Git。

## 兼容性与更多文档

[兼容性矩阵](docs/COMPATIBILITY.md) · [任务文档说明](docs/TASK_DOCUMENTS.md) · [Cordis 集成](docs/CORDIS_INTEGRATION.md) · [旧官方验收](docs/OFFICIAL_COMPAT.md)
