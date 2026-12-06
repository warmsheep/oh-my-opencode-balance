# oh-my-opencode-balance

[OpenCode](https://opencode.ai) v2 的 TUI 插件：在会话**右侧边栏**常驻一个「额度与余额」区块（与 oh-my-opencode-slim 的侧边栏区块同样式），展示**当前供应商**与**已连接供应商**的剩余额度（5h / 7d / 30d）和余额。

额度与余额的接口、解析逻辑移植自 [oh-my-dashboard](../oh-my-dashboard)（VSCode 扩展「OpenCode Config Manager」）的 `quotaService`；凭据不再自己翻文件，而是取自 opencode 已连接的供应商。

收起时只显示当前供应商，点击标题行展开全部：

```text
 ┌───────────────────────────────────┐        ┌───────────────────────────────────┐
 │                                   │        │                                   │
 │ ▸ 额度与余额                    ↻ │        │ ▾ 额度与余额                    ↻ │
 │ ▸ Zhipu AI Coding Plan · pro      │        │ ▸ Zhipu AI Coding Plan · pro      │
 │   5h   ████████████░░░░░░░░   62% │        │   5h   ████████████░░░░░░░░   62% │
 │   7d   █████████████████░░░   83% │        │   7d   █████████████████░░░   83% │
 │                                   │        │ • Kimi For Coding (kimi.com)      │
 └───────────────────────────────────┘        │   5h   ████████████████████  100% │
                                              │   7d   ███████████████████░   96% │
                                              │   30d  ████████████████████   98% │
                                              │ ! Xiaomi Token Plan (China)       │
                                              │   接口返回 HTTP 401（Cookie 可能… │
                                              │ • DeepSeek                        │
                                              │   余额 ¥128.50                    │
                                              │   暂不支持：OpenAI                │
                                              │                                   │
                                              └───────────────────────────────────┘
```

（示意图：由测试渲染器输出的文本帧，数字为示例。）

## 功能

- **常驻侧边栏**：占据会话右侧边栏的一块，只要侧边栏显示就在，不需要任何命令。
- **展开按钮**：点击标题行（`▸` / `▾`）在「只看当前供应商」与「全部供应商」之间切换，状态由 opencode 持久化，重启后保留。
- **刷新图标**：标题行最右侧的 `↻`，点击立即重新查询。
- **自动刷新**：默认每 1 分钟更新一次；供应商连接变化或服务端补全供应商目录时也会立即重新读取。
- **只用灰色与默认文字色**：不使用绿 / 黄 / 红等颜色。状态靠字形区分：`▸` 当前供应商、`•` 正常、`·` 暂无数据、`!` 查询失败；过期数据带 `~` 前缀。
- **字号与 oh-my-opencode-slim 一致**：全部为单行高的普通文本，同样的带边框区块与行距。
- **失败不闪空**：某供应商刷新失败时，30 分钟内继续显示上次成功的数字，并在其下方给出失败原因（如 `接口返回 HTTP 401（Cookie 可能…`）。
- **只在显示时工作**：侧边栏隐藏或离开会话后即停止刷新与事件订阅，不在后台占用资源。

## 安装

要求：opencode ≥ 2.4.5；构建需要 [bun](https://bun.sh)。

```bash
git clone <本仓库地址> oh-my-opencode-balance
cd oh-my-opencode-balance
bun install
bun run build        # 生成 dist/tui.js
```

然后在 **`~/.config/opencode/cli.json`** 里加入插件目录：

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "plugins": ["/path/to/oh-my-opencode-balance"]
}
```

> 这是纯 TUI 插件，按 OpenCode 约定配置在 `cli.json` 而不是 `opencode.json`（见 [CLI plugins](https://opencode.ai/docs/cli/plugins)）。它在本机终端里运行，连接远程服务端时同样有效。

修改源码后执行 `bun run build`；正在运行的 opencode 会监视插件文件并自动重载，无需重启。

## 使用

| 操作 | 说明 |
| --- | --- |
| 点击标题行「▸ 额度与余额」 | 展开 / 收起全部供应商 |
| 点击标题行右侧的 `↻` | 立即刷新 |

- 没有命令，也没有默认快捷键；两个按钮都通过鼠标点击触发。
- 侧边栏本身由 opencode 管理：终端足够宽时自动显示，可用「Show sidebar / Hide sidebar」命令切换。侧边栏不显示时，本区块也不显示。
- 当前供应商指会话里所选模型所属的供应商，它的区块始终排在最前。

## 支持的供应商

只为 opencode 里**已连接**且下表能查询的供应商发请求；其余已连接供应商在展开状态下列在底部的「暂不支持」里。

| 供应商（opencode 集成 ID） | 展示内容 | 说明 |
| --- | --- | --- |
| Kimi For Coding（`kimi-code-plan-cn`、旧 ID `kimi-for-coding`） | 5h / 7d / 30d | `GET api.kimi.com/coding/v1/usages` |
| 智谱 Coding Plan（`zhipuai-coding-plan`） | 5h / 7d / 30d | `GET open.bigmodel.cn/api/monitor/usage/quota/limit` |
| OpenCode Go（`opencode`、`opencode-go`） | 5h / 7d / 30d | `GET opencode.ai/zen/go/v1/usage`；未订阅 Go 的工作区返回 403，显示「暂无额度数据」 |
| DeepSeek（`deepseek`） | 余额 | `GET api.deepseek.com/user/balance`，多币种优先 CNY |
| MiMo（`xiaomi-token-plan-cn`） | 30d / 余额 | 没有按 API Key 查询的接口，使用 oh-my-dashboard 写入 `~/.config/opencode/quota.json` 的 `mimo.cookie`；未配置则归入「暂不支持」 |

凭据解析链与 opencode 自身一致：`供应商 → 集成（integration）的连接 → 凭据（credential）的 API Key`；通过环境变量连接的供应商读取 TUI 进程的对应环境变量；标记为需要重新登录（`needs_auth`）的连接会被跳过。`opencode` 与 `opencode-go` 持有同一把 Key 时合并为一行。

百分比显示整数并向下取整（19.9% 不会显示成 20%，99.7% 也不会显示成 100%），与 oh-my-dashboard 状态栏一致。与 oh-my-dashboard 的有意差异只有一处：额度接口返回 401 / 403 时提示为「接口返回 HTTP 401（密钥可能已失效）」，多出括号里的重新登录提醒（MiMo 对应提醒 Cookie 可能过期）。

## 开发

```bash
bun install
bun run build     # 打包 dist/tui.js（Bun + OpenTUI 官方 Solid JSX 插件）
bun run check     # tsc --noEmit
bun test          # 单元测试 + 渲染测试（testRender 截帧与模拟鼠标点击）
```

```
src/
├── tui.tsx          插件入口：认领 sidebar.content 插槽，展开状态存入宿主存储
├── ids.ts           插件 id
├── sidebar.tsx      侧边栏区块（标题行 + 每个供应商一小块）
├── store.ts         状态：一轮刷新 = 读取已连接供应商 → 解析 → 抓取 → 发布
├── current.ts       当前模型 → 供应商 / 模型显示名
├── catalog.ts       读取宿主的供应商 / 集成目录（未同步时先同步一次）；订阅目录 / 凭据变更事件
└── quota/
    ├── adapters.ts  各供应商额度接口（移植自 oh-my-dashboard quotaService）
    ├── resolve.ts   供应商 / 集成 / 凭据 → 可查询的数据源
    ├── service.ts   并发抓取；失败时按「供应商 + 凭据」保留上次成功数据
    ├── derive.ts    窗口排序、剩余百分比
    ├── display.ts   进度条、百分比 / 金额格式化、按显示列截断
    ├── net.ts       HTTP 响应解码、文案消毒、传输错误 → 友好中文提示
    └── mimoCookie.ts  读取 oh-my-dashboard 的 MiMo Cookie
```

### 为什么必须构建

`package.json` 只导出预编译的 `dist/tui.js`，而不是直接导出 `src/tui.tsx`：宿主运行时加载 `.tsx` 用的是 Bun 自带的 JSX 运行时，它会把 JSX 属性立即求值，失去 Solid 编译器生成的惰性 getter，响应式更新（例如抓取完成后填入数据）会失效。构建时使用 `@opentui/solid/bun-plugin`（真正的 Solid 编译器），与 opencode 自身 TUI 插件的构建方式一致。

### 已知限制

- 两个按钮只响应鼠标左键；没有键盘或命令行入口。
- 额度请求由运行 TUI 的本机直接发往各供应商接口，每轮全部并发发出、各自带 10 秒超时。
- 按量计费供应商的余额若只在网页控制台可见（如 OpenCode Zen），则无法展示。
- OpenAI、GitHub Copilot 等 OAuth 登录的供应商没有可用的额度接口，MiniMax 等暂未适配；`zai-coding-plan`（Z.AI 国际版）接口地址与国内版不同，暂未适配。
- 侧边栏只有 37 列可用，过长的供应商名在中间省略，过长的失败原因在末尾省略。
- MiMo Cookie 过期后，需在 oh-my-dashboard 的额度页重新填写。
