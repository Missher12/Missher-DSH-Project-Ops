# Project Ops 1.1.5

## 文件多时，分类、筛选和追加更快

Project Ops 1.1.5 支持 **DSH 0.3.0-rc.4**，同一个包继续适用于 0.2.2-rc.5 和 0.3.0-rc.1 至 rc.3。无需安装 Rust。

- 面板一次遍历完成文件分组，保留类别顺序和同一类别内的先后顺序。没有关键词时跳过筛选。
- 在长列表中追加 2 到 4 个不同路径时，只向 WebAssembly 发送新增项。同批出现重复路径时仍按完整历史处理，文件被移出列表后重新出现不会带回旧说明。
- 已有 Rust/WASM 核心减少了目录校验中的字符串分配。文件读取和权限检查仍由 DSH 负责，保留原有工具接口、预览和 TypeScript 回退。

## 测到了哪些提升

在 Intel Mac 上，对照 1.1.4 和 1.1.5 的运行代码。相同输入预热后交替运行 12 轮，取单次耗时中位数。

| 场景 | 1.1.4 | 1.1.5 |
|---|---:|---:|
| 1,000 条文件分组 | 4.16 毫秒 | 0.21 毫秒 |
| 1,000 条关键词筛选 | 4.20 毫秒 | 0.44 毫秒 |
| 已有 1,000 条，追加 2 个不同文件 | 1.31 毫秒 | 0.07 毫秒 |
| 校验 4,096 条目录记录，含序列化和 WASM 调用 | 3.98 毫秒 | 2.31 毫秒 |

面板数据只计计算时间，未计界面绘制。分类与筛选的提升来自客户端减少重复计算。目录校验受益于 Rust 优化。实盘读取 1,024 个小文件并计算快照时，24 轮复测中位数由 66.8 毫秒变为 69.5 毫秒，未见稳定提速。任务规划、完整快照和大批量追加没有明显提升。

## 安装与验证

下载 [安装包](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.5/missher-dsh-project-ops-1.1.5.tgz) 和 [SHA256SUMS](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.5/SHA256SUMS)，核对摘要后，在 DSH 的「插件 → 添加插件」中选择本地包。已有用户可更新原实例。若提示重启，请先保存工作，重启 DSH 后再打开会话。

- 在 Intel Mac 的独立环境中，用正式包验证了 DSH 0.2.2-rc.5 和 0.3.0-rc.4 的安装、任务执行、取消、权限拒绝、回执复核和卸载。rc.4 桌面宿主按提示重启后插件正常激活。
- rc.4 Web 端由本地脚本模型发起调用，真实宿主完成了文件交付、搜索和右侧 CSV 预览。自动交付覆盖当轮交付目录中的 Shell 和 Python 生成文件。
- Windows 路径和 PowerShell 命令分支做了模拟检查。Windows 与 Apple Silicon 桌面真机、在线模型仍待验证。

[安装说明](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v1.1.5/INSTALL.md) · [兼容性说明](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v1.1.5/docs/COMPATIBILITY.md)

```text
131d1cf308029225c8a4b5e4563d7d8f46995b22f1d525848b37645da4fcf3b5  missher-dsh-project-ops-1.1.5.tgz
```

# Project Ops 1.1.4 · 2026-12-18

新增对 DSH 0.3.0-rc.4 的兼容声明，保留 rc.3 和已支持的旧版。工具实现、Rust/WASM 和界面与 1.1.3 相同。请从 [v1.1.4](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v1.1.4) 下载安装包和 SHA256SUMS。

# Project Ops 1.1.3 · 2026-12-17

**已支持最新版 DSH（0.3.0-rc.3）**。Project Ops 1.1.3 是正式版插件。[DSH 0.3.0-rc.3](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.3) 是截至 2026 年 12 月 17 日的宿主预发布版。

### 这次更新

升级到 DSH rc.3 后，如果旧版 Project Ops 因版本不匹配而无法加载，请更新到 1.1.3。新包为 7 项 DSH 依赖补上 rc.3 兼容声明，继续支持 `0.3.0-rc.2`、`0.3.0-rc.1` 和 `0.2.2-rc.5`。界面、文件交付、搜索、工具接口和 Rust/WASM 核心与 1.1.2 相同，无需另装 Rust。

### 安装

下载 [安装包](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.3/missher-dsh-project-ops-1.1.3.tgz) 和 [SHA256SUMS](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.3/SHA256SUMS)，核对摘要后在 DSH 的「插件 → 添加插件」中选择本地包。已有用户可更新原实例。打开会话后，点击顶部的 **Project** 或窄栏中的三横线图标。[安装说明](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v1.1.3/INSTALL.md)

```text
83aff0e4a29841fb20e3d51777b7a5da4ce80c485ac2e23be05d4c09866a8676  missher-dsh-project-ops-1.1.3.tgz
```

### 验证范围

- 在 Intel Mac 的 rc.2 和 rc.3 两套隔离 Web 宿主中安装正式包，均成功注册 9 个插件工具。本机脚本提供固定模型响应，宿主实际执行项目诊断、文件交付和搜索。
- 两版分别验证 15 个界面状态，覆盖宽窄入口、分类、方案、搜索分页和 CSV 原生预览。236 项插件测试、7 项 Rust 测试和类型检查均通过。
- Windows 和 Apple Silicon 桌面端、在线模型尚未实测。文件预览与定位能力取决于宿主。[兼容说明](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v1.1.3/docs/COMPATIBILITY.md)

[正式发布页](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v1.1.3) · [文件校验](SHA256SUMS)

# Project Ops 1.1.2 · 2026-12-15

**已支持最新版 DSH（0.3.0-rc.2）**。Project Ops 1.1.2 是插件正式版。DSH 0.3.0-rc.2 是截至 2026 年 12 月 15 日的宿主预发布版。安装包继续支持 DSH `0.2.2-rc.5` 和 `0.3.0-rc.1`。

### 使用变化

- 会话顶部空间充足时显示 **Project**，空间不足时显示三横线图标。分类按钮自动换行，标题数量随当前筛选更新。
- 点「查看全部」浏览长列表，点「查看结果」逐页查看搜索命中。超过 12 项时可按关键词筛选。窗口较矮时每页会减少条数。
- 方向键可切换分类，按 `Esc` 逐级返回并恢复焦点。点文件名打开 DSH 右侧预览，点「打开位置」在系统文件管理器中定位文件。
- 保留原有 Rust/WASM 核心、工具接口、文件交付逻辑和数据格式。无需另装 Rust。

### 安装与更新

下载 [安装包](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.2/missher-dsh-project-ops-1.1.2.tgz) 和 [SHA256SUMS](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.2/SHA256SUMS)，核对摘要后在 DSH 插件管理器中选择本地包。已有用户可直接更新原实例。[安装说明](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v1.1.2/INSTALL.md)

```text
d56be847f97f0d130e107773f8a4b9d44693886e7a76e0bbcae8a4a018bf5d14  missher-dsh-project-ops-1.1.2.tgz
```

### 验证范围

- Intel Mac 的隔离 DSH `0.3.0-rc.2` Web 宿主完成安装，9 个工具注册成功。用本地固定模型驱动聊天，实际调用项目诊断、文件交付和搜索工具。
- 检查 15 个界面状态，覆盖浅色和深色、宽窄入口、长列表、搜索分页、键盘返回与 CSV 原生预览。236 项插件测试、7 项 Rust 测试和类型检查均通过。
- Windows 与 Apple Silicon 桌面端、在线模型仍待实测。文件预览和定位能力由宿主提供。

[正式发布页](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v1.1.2) · [文件校验](SHA256SUMS)

# Project Ops 1.1.1 · 2026-12-15

修复 DeepSeek Harness `0.3.0-rc.2` 安装时因 7 项依赖未声明兼容而拒绝加载的问题。同一个包继续支持 `0.3.0-rc.1` 和 `0.2.2-rc.5`，无需添加版本豁免。

10 个运行文件与 1.1.0 逐字节一致。保留 Rust/WASM 核心、会话顶部的 Project 入口、窄栏图标、文件分类、方案、搜索、自动交付和原生预览。无需安装 Rust。

## 安装与更新

下载 [安装包](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.1/missher-dsh-project-ops-1.1.1.tgz) 和 [SHA256SUMS](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/download/v1.1.1/SHA256SUMS)。核对摘要后，在 DSH 插件管理器里选择本地包。已安装的用户直接更新同名插件，保留原实例。[安装说明](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v1.1.1/INSTALL.md)

```text
c471c99de8021b43ff209eab2fa4d88669150c420f30e78f874cd08cbf970c67  missher-dsh-project-ops-1.1.1.tgz
```

## 验证范围

- Intel Mac 上三个官方 DSH 版本分别通过安装、9 个工具注册、18 项行为检查和卸载验证。
- `0.3.0-rc.1` 与 `0.3.0-rc.2` 的 Web 端各完成 10 次真实工具调用。验证了 Python 与 Shell 生成文件的自动交付、文件分类、方案、搜索、宽窄入口和原生表格预览。测试使用本地固定模型提供调用参数。
- 231 项插件测试、7 项 Rust 测试和 TypeScript 检查通过。Windows 与 Apple Silicon 桌面端仍待真机验证。

[正式发布页](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v1.1.1) · [文件校验](SHA256SUMS)

# Project Ops 1.1.0 · 2026-12-14

同一个安装包适用于 DeepSeek Harness `0.2.2-rc.5` 和 `0.3.0-rc.1`。本次正式发布的是 Project Ops，两版宿主均为发布候选版。

- 会话标题栏在宽屏显示 **Project**，空间不足时显示三横线。文件按扩展名分类，项目方案单独显示。
- 文件索引、搜索去重、交付筛选、快照筛选、任务规划、回执判断和验收项匹配由 Rust/WASM 处理。保留 TypeScript 回退，使用时无需安装 Rust。
- 按当前会话的权限获取工具，兼容两代 DSH 工具接口。插件沿用宿主的预览、文件定位和权限检查。
- 正常结束时，本轮专用交付目录里的最终文件会出现在聊天和 Project Ops 中，包括 Python 和 Shell 生成的文件。保留原有会话和文档格式。

## 安装

下载 `missher-dsh-project-ops-1.1.0.tgz` 和 `SHA256SUMS`，核对摘要后在 DSH 插件管理器中安装本地包。已有同名插件时使用原实例更新。[安装说明](https://github.com/Missher12/Missher-DSH-Project-Ops/blob/v1.1.0/INSTALL.md)

```text
3f3d96f49f4d8afaba8fa703a8889b89a6b29b7c603fa378d6a9d8971c6e79f0  missher-dsh-project-ops-1.1.0.tgz
```

## 验证范围

Intel Mac 上两版官方 DSH 分别完成隔离安装、9 个工具注册、18 项行为检查和卸载。新版 Web 宿主用本地固定模型提供调用参数，真实执行文件生成、自动交付、搜索及表格预览。插件测试 231 项和 Rust 测试 7 项通过。正式包的运行文件与 1.1.0-rc.2 逐字节相同。Windows 和 Apple Silicon 桌面端仍待真机验证。

[正式发布页](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v1.1.0) · [文件校验](SHA256SUMS)

# Project Ops 1.0.0

1.0.0 提供会话文件分类、文件预览与打开位置、独立的项目方案、精简界面与窄栏图标。本轮修复了 0.4.2 遗留的本机构建环境问题，安装包由当前源码重新构建。

## 构建根因与修复（2026-11-05，macOS）

- 旧 `node_modules` 中的原生绑定与 npm registry 发布内容不一致，旧 yuku 绑定加载即崩溃，导致 `tsdown` 无法完成类型产物构建。
- 本机 DSH 自带的 hardened Node 无法加载 npm 的未签名原生绑定，报 `mapped file has no cdhash`。
- 按锁文件重新安装依赖（`pnpm install --frozen-lockfile`），并用标准 Node v24.22.1 构建后成功。未修改依赖签名或系统安全设置；构建脚本保留失败时恢复上一份 `lib` 的保护，并补充了修复提示。

## 真实检查（2026-11-05）

- DSH 完成依赖重装和构建后，Codex 独立执行 `pnpm run build` 再次成功，生成服务端、客户端与类型产物；重新生成的 `lib` 与仓库产物一致。
- `tsc --noEmit` 通过；vitest 23 个文件 191 项全部通过；`check:ui` 通过；打包后的归档检查通过。

安装包 `missher-dsh-project-ops-1.0.0.tgz`，SHA-256 `6d88bbc8272a6d92c01d11d23d834aaa04512a5a78e01ddec16471600c53fa08`，`267468` bytes。

## 下载与安装

[v1.0.0 Release](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v1.0.0) 提供安装包与 `SHA256SUMS`，安装步骤见 [INSTALL.md](INSTALL.md)。本轮未执行 npm 发布，未安装到日常 profile，未做新的界面复测。

## 未覆盖

其他平台、旧 Host 版本及所有模型组合不在本轮范围；1.0.0 的界面与功能验收沿用 0.4.2 已记录的范围，不重复声称新的界面验收。

## 历史交付

### Project Ops 0.4.2：交付文件分类与界面精简（历史）

本版把 `main` 上 0.4.1 之后的功能提交转为正式发布：按 Word / Excel 等类别整理当前会话交付的实际文件，在访达中定位文件，精简入口与面板界面，并保持文档预览、权限与版本保护不变。

本地验证（macOS，2026-11-02）：TypeScript 类型检查、UI 合约检查、peer 范围检查通过；vitest 23 个文件 191 项全部通过。构建脚本因本机 Node 24 对 rolldown 原生绑定的代码签名限制未能重跑；安装包中的 `lib` 沿用 `main` 提交 `5efe61c` 的已提交构建，本次版本差异只在 `package.json` 与文档。该构建限制已在 1.0.0 查明并修复。

冻结安装包 `missher-dsh-project-ops-0.4.2.tgz`，SHA-256 `189d096c4de0e1a2d8919e2c6feb728de5e21b7f5921780fb9fb3db0ff6a94cf`，267236 bytes。源码交付与正式 Release 分开记录：下载资产是否已发布以 [Releases](https://github.com/Missher12/Missher-DSH-Project-Ops/releases) 为准。

[本版正式 Release](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v0.4.2) 已公开，非草稿、非预发布。

### Project Ops 0.4.1：标题栏文字对齐

Project Ops 入口跟随宿主提供的共享文字基线，与会话标题、智能体团队和模式标签对齐。旧宿主没有该布局能力时保持原来的居中方式，不新增版本限制。任务面板与后端行为沿用 0.4.0。

本次通过 15 项定向测试、客户端 UI 合约和官方 RC.2 隔离加载。Ubuntu 首轮实际窗口已确认对齐；旧宿主回退由源码与编译产物合约检查，未声称完成所有宿主的真实界面复测。

冻结安装包 `missher-dsh-project-ops-0.4.1.tgz`，SHA-256 `be7941410e67e9c13564180b2282e33d5747a126727bf1f089415e416dd6439d`。源码交付与正式 Release 分开记录：下载资产是否已发布以 [Releases](https://github.com/Missher12/Missher-DSH-Project-Ops/releases) 为准。

[本版正式 Release](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v0.4.1) 已公开，非草稿、非预发布；安装包与校验文件已匿名下载复核，摘要与本机安装候选一致。当前 Ubuntu 已安装并完成标题栏原生截图检查。

### Project Ops 0.4.0

本版将宿主精确版本限制改为版本范围，并按可用接口降级可选功能；修复官方 alpha.5 的客户端远端服务访问。任务入口采用 DSH 主题、紧凑两行列表，方案与交付打开原生文件预览。原生执行、后台任务归属、权限和文档版本保护保留。

[安装包与校验和](https://github.com/Missher12/Missher-DSH-Project-Ops/releases/tag/v0.4.0) · [安装步骤](INSTALL.md) · [界面截图](README.zh.md#界面) · [全部插件](https://github.com/Missher12/Missher-DeepseekHarness-Desktop)

本版在社区 rc.2、社区 alpha.2、官方 npm alpha.5 三个宿主完成隔离安装、运行、卸载；官方 alpha.5 Web 的亮暗主题、宽窄窗口、四种文档状态、PLAN/READY 预览与键盘焦点已验。类型检查、构建、定向回归、声明消费和版本范围检查通过。详细范围见 [兼容矩阵](docs/COMPATIBILITY.md) 与 [交付记录](docs/tasks/2026-10-14-wide-host-compat-5f76a32a7990cb98/READY.md)。

包 SHA-256：`c48e2895dd077421470ba5866e86016432201788fc222bcf4b1b15b6b7bd94ce`，249145 bytes。24 个包文件与此版本仓库一致，正式包的运行字节与受测预览包一致。

此版本日常安装尚未核验；Electron、Intel Mac 原生交互、真实模型自主流程和其他宿主版本不在已通过范围。0.4.0-alpha.2 的既有日常安装证据仍保留在 Git 历史，不转用于证明本版。
