# oh-my-opencode-balance

[OpenCode](https://opencode.ai) v2 的 TUI 插件：在会话**右侧面板**里展示**当前供应商**与**已连接供应商**的剩余额度（5h / 7d / 30d）和余额。

额度与余额的接口、解析逻辑移植自 [oh-my-dashboard](../oh-my-dashboard)（VSCode 扩展「OpenCode Config Manager」）的 `quotaService`；凭据不再自己翻文件，而是取自 opencode 已连接的供应商。

```text
 额度与余额                                                  15:25 更新
 当前 Zhipu AI Coding Plan · GLM-5.4
────────────────────────────────────────────────────────────────────────

 ┌─当前 · Zhipu AI Coding Plan · pro──────────────────────────────────┐
 │ 5h   █████████████████████████░░░░░░░░░░░░░      2小时后重置   67% │
 │ 7d   ███████████████████████████████████░░░   2天2小时后重置   91% │
 └────────────────────────────────────────────────────────────────────┘

 ┌─Kimi For Coding (kimi.com) · Allegro───────────────────────────────┐
 │ 5h   ████████████████████████████████░░░░░░      4小时后重置   83% │
 │ 7d   █████████████████████████████████████░  5天10小时后重置   97% │
 └────────────────────────────────────────────────────────────────────┘

 ┌─OpenCode Go────────────────────────────────────────────────────────┐
 │ 5h   ██████████████████████████████████████      6小时后重置  100% │
 │ 7d   ████████████████████████████████████░░      9小时后重置   96% │
 │ 30d  █████████████████████████████████████░       28天后重置   98% │
 └────────────────────────────────────────────────────────────────────┘

 ┌─DeepSeek───────────────────────────────────────────────────────────┐
 │ 余额 ¥128.50                                                       │
 └────────────────────────────────────────────────────────────────────┘

 暂不支持额度查询：OpenAI
────────────────────────────────────────────────────────────────────────
 r 刷新 · f 全屏 · esc 关闭
```

（示意图：由测试渲染器输出的文本帧，数字为示例；实际界面跟随 opencode 主题配色，进度条按剩余量显示绿 / 黄 / 红。）

## 功能

- **右侧面板**：占据会话右侧窗格，可拖拽调宽，窄终端下自动全屏；进度条长度随窗格宽度伸缩。
- **当前供应商**：头部显示当前模型所属的供应商与模型；对应的额度卡片排在最前并以强调色高亮。
- **已连接供应商**：每个可查询的供应商一张卡片，窗口固定按 `5h → 7d → 30d` 排列，有余额的另起一行「余额」。
- **失败不闪空**：某供应商刷新失败时，30 分钟内继续显示上次成功的数字，带 `~` 前缀和失败原因。
- **即时跟上连接变化**：面板打开期间，新连接 / 切换供应商、或服务端补全刚启动位置的供应商目录时立即重新读取，不必等下一次定时刷新。
- **只在打开时工作**：面板关闭即停止刷新和事件订阅，不在后台占用任何资源。
- 颜色分级与 oh-my-dashboard 相同：剩余 ≥60% 绿、20–60% 黄、<20% 红；余额 >100 绿、20–100 黄、<20 红。百分比显示整数并向下取整（19.9% 不会显示成 20% 却标红，99.7% 也不会显示成 100%）。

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

修改源码后需要重新执行 `bun run build`，再重启 opencode。

## 使用

| 操作 | 说明 |
| --- | --- |
| `/balance`（或命令面板搜索「额度」） | 打开 / 关闭面板。只在会话内有效，主页上会提示先打开一个会话 |
| `r` | 立即刷新（面板获得焦点时） |
| `f` | 切换全屏 / 侧栏（面板获得焦点时） |
| `esc` | 关闭面板（面板获得焦点时） |
| 命令面板「刷新额度与余额」 | 不打开面板直接刷新 |

面板打开时自动获得焦点；点击面板区域或使用「Focus right pane」命令可把焦点移回面板。打开期间每 60 秒自动刷新一次。对话框（命令面板等）打开时，按键由对话框优先处理。

## 支持的供应商

面板只为 opencode 里**已连接**且下表能查询的供应商发请求；其余已连接供应商列在底部的「暂不支持额度查询」里。

| 供应商（opencode 集成 ID） | 展示内容 | 说明 |
| --- | --- | --- |
| Kimi For Coding（`kimi-code-plan-cn`、旧 ID `kimi-for-coding`） | 5h / 7d / 30d | `GET api.kimi.com/coding/v1/usages` |
| 智谱 Coding Plan（`zhipuai-coding-plan`） | 5h / 7d / 30d | `GET open.bigmodel.cn/api/monitor/usage/quota/limit` |
| OpenCode Go（`opencode`、`opencode-go`） | 5h / 7d / 30d | `GET opencode.ai/zen/go/v1/usage`；未订阅 Go 的工作区返回 403，显示「暂无额度数据」 |
| DeepSeek（`deepseek`） | 余额 | `GET api.deepseek.com/user/balance`，多币种优先 CNY |
| MiMo（`xiaomi-token-plan-cn`） | 30d / 余额 | 没有按 API Key 查询的接口，使用 oh-my-dashboard 写入 `~/.config/opencode/quota.json` 的 `mimo.cookie`；未配置则归入「暂不支持」 |

凭据解析链与 opencode 自身一致：`供应商 → 集成（integration）的连接 → 凭据（credential）的 API Key`；通过环境变量连接的供应商读取 TUI 进程的对应环境变量；标记为需要重新登录（`needs_auth`）的连接会被跳过。`opencode` 与 `opencode-go` 持有同一把 Key 时合并为一行。

与 oh-my-dashboard 的有意差异只有一处：额度接口返回 401 / 403 时，提示为「接口返回 HTTP 401（密钥可能已失效）」，多出括号里的重新登录提醒（MiMo 对应提醒 Cookie 可能过期）。

## 开发

```bash
bun install
bun run build     # 打包 dist/tui.js（Bun + OpenTUI 官方 Solid JSX 插件）
bun run check     # tsc --noEmit
bun test          # 单元测试 + 渲染测试（testRender 截帧断言）
```

```
src/
├── tui.tsx          插件入口：认领 session.panel 插槽、注册 /balance 命令
├── ids.ts           插件 id 与面板选择名
├── panel.tsx        面板视图（纯展示，数据来自 store）
├── store.ts         状态：一轮刷新 = 读取已连接供应商 → 解析 → 抓取 → 发布
├── current.ts       当前模型 → 供应商 / 模型显示名
├── catalog.ts       读取宿主的供应商 / 集成目录（未同步时先同步一次）；订阅目录 / 凭据变更事件
└── quota/
    ├── adapters.ts  各供应商额度接口（移植自 oh-my-dashboard quotaService）
    ├── resolve.ts   供应商 / 集成 / 凭据 → 可查询的数据源
    ├── service.ts   并发抓取；失败时按「供应商 + 凭据」保留上次成功数据
    ├── derive.ts    窗口排序、剩余百分比
    ├── display.ts   颜色分级、进度条、百分比 / 金额 / 重置时间格式化
    ├── net.ts       HTTP 响应解码、文案消毒、传输错误 → 友好中文提示
    └── mimoCookie.ts  读取 oh-my-dashboard 的 MiMo Cookie
```

### 为什么必须构建

`package.json` 只导出预编译的 `dist/tui.js`，而不是直接导出 `src/tui.tsx`：宿主运行时加载 `.tsx` 用的是 Bun 自带的 JSX 运行时，它会把 JSX 属性立即求值，失去 Solid 编译器生成的惰性 getter，响应式更新（例如抓取完成后填入卡片）会失效。构建时使用 `@opentui/solid/bun-plugin`（真正的 Solid 编译器），与 opencode 自身 TUI 插件的构建方式一致。

### 已知限制

- 额度请求由运行 TUI 的本机直接发往各供应商接口，每轮全部并发发出、各自带 10 秒超时（TUI 进程独占自己的网络栈，不需要像 VSCode 扩展那样限制并发）。
- 按量计费供应商的余额若只在网页控制台可见（如 OpenCode Zen），则无法展示。
- OpenAI、GitHub Copilot 等 OAuth 登录的供应商没有可用的额度接口，MiniMax 等暂未适配。
- `zai-coding-plan`（Z.AI 国际版 Coding Plan）接口地址与国内版不同，暂未适配。
- MiMo Cookie 过期后，需在 oh-my-dashboard 的额度页重新填写。
