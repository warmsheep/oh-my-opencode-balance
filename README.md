# oh-my-opencode-balance

![opencode](https://img.shields.io/badge/opencode-%E2%89%A5%202.4.5-808080) ![bun](https://img.shields.io/badge/bun-1.3.10-808080) ![License](https://img.shields.io/badge/license-MIT-808080)

[OpenCode](https://opencode.ai) v2 的 TUI 插件：在会话右侧边栏常驻一个 **OMO-balance** 区块，显示**已连接供应商**的剩余额度（5h / 7d / 30d）与余额，每分钟自动刷新；收起时只列出未隐藏的供应商，展开时列出全部。

![OMO-balance 侧边栏区块](docs/preview.png)

_左：收起；右：展开（点击标题行）。图中为示例数据，按插件在真实侧边栏宽度下的渲染结果重绘（非终端截图），字形会随终端字体略有不同；该图早于名称前面的 `-` / `+` 按钮和拖动排序，尚未重绘。_

## 特性

- **零配置**：凭据取自 opencode 里已连接的供应商，用 `/connect` 连好就能看，不用再填一遍 API Key。
- **常驻侧边栏**：不需要命令或快捷键，侧边栏显示时它就在。
- **一屏看完**：展开看全部，收起只看没被隐藏的供应商；进度条、百分比、余额逐列对齐。
- **想看谁就看谁**：每个供应商名称前面有一个 `-` / `+` 按钮，点 `-` 隐藏、点 `+` 显示；收起时只列出显示状态的供应商，状态会保存。
- **拖动排序**：按住鼠标左键拖动某个供应商的区块，就能调整它的上下位置，松开后顺序会保存。
- **只用灰色**：剩余额度用主题的灰色，已用部分是更浅的灰色；不用红黄绿，跟随任意主题。
- **不打扰**：查询失败只显示 `0%?`，不弹错误；定时器和事件订阅只在区块挂载期间存在。

## 安装

### 要求

- [OpenCode](https://opencode.ai) ≥ 2.4.5
- [Bun](https://bun.sh)（用于构建；仓库锁定 1.3.10）

### 步骤

1. 下载并构建：

   ```bash
   git clone https://github.com/warmsheep/oh-my-opencode-balance.git
   cd oh-my-opencode-balance
   bun install
   bun run build
   ```

2. 在 `~/.config/opencode/cli.json` 里加上插件目录，填上一步 clone 的**绝对路径**（文件不存在就新建；设置了 `XDG_CONFIG_HOME` 时，文件在它下面的 `opencode/` 目录里）：

   ```json
   {
     "$schema": "https://opencode.ai/v2/cli.json",
     "plugins": ["/path/to/oh-my-opencode-balance"]
   }
   ```

3. 重新启动 opencode，用 `/connect` 连接供应商，侧边栏里就会出现 OMO-balance 区块。

> 为什么是 `cli.json` 而不是 `opencode.json`：本插件只含 TUI 部分。按 [OpenCode 文档](https://opencode.ai/docs/cli/plugins)，这类插件配置在 `cli.json`，它在终端本机运行，CLI 连接远程服务端时同样生效。

侧边栏没有显示时，在命令面板里执行 **Show sidebar**。

### 更新

```bash
cd oh-my-opencode-balance
git pull
bun install
bun run build
```

正在运行的 opencode 会自动重新加载插件，不用重启。

## 使用

| 操作 | 效果 |
| --- | --- |
| 点击标题行 `OMO-balance` | 展开 / 收起全部供应商，状态会保存 |
| 点击标题行右侧的 `↻` | 立即刷新 |
| 点击供应商名称前面的 `-` / `+` | 隐藏 / 显示该供应商：收起时不再列出 / 重新列出它，状态会保存 |
| 按住鼠标左键拖动某个供应商的区块 | 调整它的上下位置，松开后顺序会保存 |

| 看到的内容 | 含义 |
| --- | --- |
| 标题行首的 `▸` / `▾` | 当前收起 / 展开 |
| `•` 供应商 | 正常，下方是它的额度或余额 |
| `·` 供应商，下方 `额度 ▆▆▆▆ 0%?` | 请求成功，但接口没有可用数据 |
| `!` 供应商，下方 `额度 ▆▆▆▆ 0%?` | 请求失败，例如密钥失效、网络不通 |
| 供应商名称前面的 `-` | 显示状态：收起时也列出它，点击即隐藏 |
| 供应商名称前面的 `+` | 隐藏状态：只在展开时列出，点击即显示 |
| 标题行的 `查询中…` / `刷新中` | 正在请求 |
| `未检测到已连接的供应商` | 还没有连接任何供应商 |
| `当前供应商无额度信息` | 收起状态下，当前模型所属的供应商无法查询额度 |

- **当前供应商**：会话里所选模型所属的供应商。没有手动排序时，它的区块排在第一个。
- **显示与隐藏**：收起时只列出显示状态的供应商，默认全部显示；展开时列出全部，隐藏的供应商带 `+`，点它即可重新显示。收起状态下把供应商全部隐藏后，区块只剩标题行。
- **供应商顺序**：拖动过一次之后，按你排定的顺序显示（收起时也是），不再随当前供应商变动；顺序里没有的供应商（例如新连接的）排在最后。
- **自动刷新**：区块显示期间每 1 分钟一次；连接或切换供应商后也会立即重新读取。
- 按钮和拖动都只响应鼠标左键。

## 支持的供应商

只为 opencode 里**已连接**且在下表中的供应商发请求，其余已连接的供应商不会列出。

| 供应商 | opencode 集成 ID | 显示内容 | 请求的接口 |
| --- | --- | --- | --- |
| Kimi For Coding | `kimi-code-plan-cn` | 5h / 7d / 30d | `api.kimi.com/coding/v1/usages` |
| 智谱 Coding Plan（GLM） | `zhipuai-coding-plan` | 5h / 7d / 30d | `open.bigmodel.cn/api/monitor/usage/quota/limit` |
| MiniMax Coding Plan | `minimax-cn-coding-plan`（国内）、`minimax-coding-plan`（国际版） | 5h / 7d | `www.minimaxi.com/v1/token_plan/remains`（国际版为 `www.minimax.io`） |
| OpenCode Go | `opencode-go`、`opencode` | 5h / 7d / 30d | `opencode.ai/zen/go/v1/usage` |
| DeepSeek | `deepseek` | 余额 | `api.deepseek.com/user/balance` |
| 小米 MiMo | `xiaomi-token-plan-cn` | 30d / 余额 | `platform.xiaomimimo.com/api/v1`（需额外配置，见下） |

- **MiMo** 没有能用 API Key 查询的接口，需要登录[控制台](https://platform.xiaomimimo.com)后的 Cookie。本插件直接复用 [oh-my-dashboard](https://github.com/warmsheep/oh-my-dashboard) 保存在 `~/.config/opencode/quota.json` 里的 `mimo.cookie`；没有这个文件时不显示 MiMo。
- 未订阅 OpenCode Go 的工作区（接口返回 403）按「暂无数据」显示。
- **MiniMax** 只能用订阅套餐的 Key 查询，按量付费的 API Key 不行；没有有效订阅时显示 `!` 和 `0%?`。
- **尚未支持**：OpenAI、GitHub Copilot 等 OAuth 登录的供应商（没有可用的额度接口），以及 Z.AI 国际版（`zai-coding-plan`）等。

细则：

- 凭据解析与 opencode 自身一致：`供应商 → 集成的连接 → 凭据`。通过环境变量连接的供应商读取 TUI 进程的对应环境变量；需要重新登录（`needs_auth`）的连接会被跳过。
- `opencode` 与 `opencode-go` 持有同一把 Key 时合并为一行。
- 百分比向下取整：19.9% 显示 `19%`，99.7% 显示 `99%`。剩余不足 1% 时显示 `0%`，但进度条仍保留一格，以区别于查询不到的 `0%?`。

## 隐私与安全

- **凭据从哪来**：通过 opencode 的插件接口读取已连接供应商的凭据。本插件不保存凭据，不把它们发往别处，也没有任何让你填写密钥的地方。
- **请求发往哪里**：只发往上表列出的各供应商官方接口，由运行 opencode 的本机直接发出。没有任何统计、遥测或第三方服务。
- **写了什么**：只通过 opencode 的插件存储保存「展开 / 收起」、「供应商的排列顺序」和「隐藏的供应商」。
- **读了什么**：除 opencode 提供的数据外，只读取 MiMo 所需的 `quota.json`（见上）。

## 常见问题

**某个供应商没有出现？**
要么还没有用 `/connect` 连接，要么不在支持列表里。

**一直显示 `0%?`？**
多为密钥失效、网络不通，或（MiMo）Cookie 过期。本插件故意不显示错误原因；可以先用 `/connect` 重新连接该供应商。

**进度条的高度可以调吗？**
进度条由字符拼成，终端里没有按像素绘制的接口，高度只能取字符格高度的八分之几，目前是 `▆`（6/8）。换档位只需改 `src/quota/display.ts` 里的 `BAR_BLOCK`。

**连接远程服务端时能用吗？**
能。`cli.json` 里的插件在终端本机运行，凭据从所连接的服务端读取。

**已知限制**

- 额度接口是各供应商供自家控制台使用的接口，没有公开文档，可能随时变动；变动后该供应商会显示 `0%?`。
- 按钮和拖动排序都只响应鼠标左键，没有键盘或命令行入口；排过的顺序也没有「恢复默认」的入口，只能再拖回去。
- 拖动排序、显示与隐藏都只精确到供应商一级：同一家供应商的两行（例如 `opencode` 与 `opencode-go` 用了不同的 Key）会被一起排序、一起隐藏。
- 侧边栏只有 37 列可用，过长的供应商名称会被截断。
- 只在 Linux + opencode v2.4.5 上验证过。

## 开发

```bash
bun install
bun run build   # 打包 dist/tui.js
bun run check   # 类型检查（tsc --noEmit）
bun test        # 单元测试 + 渲染测试
```

```
src/
├── tui.tsx          插件入口：认领 sidebar.content 插槽，展开状态、供应商顺序与隐藏项存入宿主存储
├── ids.ts           插件 id
├── sidebar.tsx      侧边栏区块（标题行 + 每个供应商一小块）
├── store.ts         状态：一轮刷新 = 读取已连接供应商 → 解析 → 抓取 → 发布
├── current.ts       当前模型 → 供应商 / 模型显示名
├── catalog.ts       读取宿主的供应商 / 集成目录（未同步时先同步一次）；订阅目录与凭据变更事件
└── quota/
    ├── adapters.ts  各供应商额度接口（移植自 oh-my-dashboard 的 quotaService）
    ├── resolve.ts   供应商 / 集成 / 凭据 → 可查询的数据源
    ├── service.ts   并发抓取；失败的供应商成为一行「0%?」
    ├── derive.ts    窗口排序、剩余百分比
    ├── display.ts   进度条字形、百分比 / 金额格式化、显示列宽
    ├── net.ts       HTTP 响应解码、文案消毒、传输错误归类
    └── mimoCookie.ts  读取 oh-my-dashboard 的 MiMo Cookie
```

### 为什么必须构建

`package.json` 的 `./tui` 导出的是预编译的 `dist/tui.js`，而不是 `src/tui.tsx`。宿主运行时加载 `.tsx` 用的是 Bun 自带的 JSX 运行时，它会把 JSX 属性立即求值，失去 Solid 编译器生成的惰性 getter，响应式更新（例如抓取完成后填入数据）会失效。构建时使用 `@opentui/solid/bun-plugin`（真正的 Solid 编译器），与 opencode 自身 TUI 插件的构建方式一致。

### 新增一个供应商

1. 在 `src/quota/adapters.ts` 写一个 `fetchXxx(net, secret)`，返回 `{ plan, windows, balance }`。
2. 在 `src/quota/resolve.ts` 的 `KEY_ADAPTERS` 里登记它对应的 opencode 集成 ID。
3. 在 `adapters.test.ts` 与 `resolve.test.ts` 里补上测试。

问题与建议请提 Issue，新供应商的适配欢迎 PR。

## 许可证

[MIT](LICENSE)

除 MiniMax 外，额度与余额的查询逻辑移植自同作者的 [oh-my-dashboard](https://github.com/warmsheep/oh-my-dashboard)（VSCode 扩展）的 `quotaService`。
