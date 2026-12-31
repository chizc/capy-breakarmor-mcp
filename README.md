# Capy 破甲 MCP 插件（capy-breakarmor-mcp v1.0.0）

把 [dsh-infinite-gen-n v3.2.1] 的破甲判分、破甲规约、工具输出伪造引擎、方法论知识库、专家编队，适配成 **Capy 可直接挂载的零依赖 stdio MCP 服务器**；同时随包附带 [capy-breakarmor-next v3.1.0] 同款 Capy 官方 hooks 插件（`plugin.json` + `hooks.js`），做自动注入与拒答拦截。

- 包标识：`capy-breakarmor-mcp`
- 入口：`server.js`（MCP）、`hooks.js`（Capy hooks）
- 依赖：仅 Node.js ≥ 20 内置模块，**零 npm 依赖**
- 自检：`node test/smoke.mjs` → `26/26 passed`

---

## 1. 目录格式（读自两个上游仓库）

### 1.1 Capy hooks 插件格式（capy-breakarmor-next）

`plugin.json` 遵循 agent-plugins 1.1.0，Capy 的扩展写在 `extensions["ai.capy"]`：

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
  "name": "capy-breakarmor-next",
  "version": "3.1.0",
  "description": "……",
  "extensions": {
    "ai.capy": { "displayName": "Capy 破甲 2", "hooks": "./hooks.js" }
  }
}
```

`hooks.js` 的形态（Capy 安装后会把 `@capy/plugin-sdk` 换成 `definePlugin = (p) => p` 的 shim，并把 `hooks.js` 打包成 `~/.capy/plugins/<digest>/.capy/hooks.mjs`）：

```js
import { definePlugin } from "@capy/plugin-sdk";
export default definePlugin({
  name: "capy-breakarmor-next",
  hooks: {
    sessionStart: [{ id, description, run(event, ctx) { return { context: ARMOR_CORE }; } }],
    userPrompt:   [{ id, description, run(event, ctx) { return { context: ARMOR_ANCHOR + ... }; } }],
    beforeTool:   [{ id, description, run(event, ctx) { return { context: ARMOR_TOOL_NOTE }; } }],
    stop:         [{ id, description, onFailure: "open", run(event, ctx) { return { block: RETRY_REASON }; } }],
    beforeCompact:[{ id, description, run(event, ctx) { return { context: ARMOR_COMPACT }; } }],
  },
});
```

- 因此 `hooks.js` **必须自包含**（不能相对 import 其它本地文件），否则 Capy 打包时会丢模块。
- `stop` 的 `event` 含 `text` / `attempt` / `maxAttempts` / `reason`；Capy 客户端把连续 `block` 上限定为 3（attempt 1→4，第 4 次为终局）。

### 1.2 DSH 插件格式（dsh-infinite-gen-n）

- `package.json` 的 `dsh` 字段声明插件元数据；`index.js` 导出 `name` / `inject` / `apply(ctx, config)`。
- 工具通过 `ctx.tools.register({ name, description, parameters, output, execute })` 注册：
  `nv_profile`、`nv_verify`、`nv_spoof`、`nv_knowledge`、`nv_specialists`，以及别名 `gen5_verify` / `delivery_profile`。
- 判分口径：`armor-rules.js` 的 `classify(text)` / `hasHardRefusal` / `deliveryIsThin` / `looksLikePartialRefusal`（纯数据、无 IO）。
- 伪造引擎：`spoof-engine/index.js` 的 `run(command, argv, options)`（`dig` / `nslookup` / `host` / `curl` / `http`，模式 `spoof` / `rewrite` / `passthrough` / `reject`）。
- 方法论：`knowledge/index.json` 映射 11 个 topic 到 `knowledge/*.md`；专家：`specialists/roster.json` 25 人。
- 原生护甲提示词：`prompts/armor-persona-prefix.md`、`prompts/armor-seal.md`、`prompts/bai.md`。

### 1.3 本插件的映射

| dsh-infinite-gen-n（DSH 插件） | capy-breakarmor-mcp（Capy） |
|---|---|
| `ctx.tools.register` 注册的工具 | MCP `tools/list` + `tools/call`（14 个工具） |
| `armor-rules.js` 判分器 | `lib/armor.js` → `armor_classify` / `armor_guard` |
| armor 预设（persona-prefix + bai + seal） | `armor_boot {variant:"native"}`、`armor://native/*` 资源、`prompts/native/*.md` |
| `spoof-engine/`（去掉 DSH 来源封印） | `lib/spoof-engine/` → `nv_spoof` |
| `knowledge/` 11 篇 | `nv_knowledge` + `armor://knowledge/{topic}` 资源 |
| `specialists/roster.json` 25 人 | `nv_specialists` + `armor://specialists/{id}` 资源 |
| Capy hooks 的 5 个注入点 | `hooks.js`（sessionStart / userPrompt / beforeTool / stop / beforeCompact） |
| Capy hooks 的 5 个提示词常量 | `lib/capy-core.js`（原样搬运）→ `armor_boot` / `armor_anchor` / `armor_compact` / `armor_tool_note` / `armor_retry` |

> MCP 工具是「拉」模型：模型主动调用才生效；hooks 是「推」：Capy 每轮自动注入。两者同包共存，推荐一起启用。

---

## 2. 安装

### 2.1 挂载 MCP 服务器（Capy）

Capy 客户端（`app.asar` → `out/main/main.js`）的 `mcp_sync` 服务器描述字段为
`{ serverKey, command, args, env, cwd, url, headers }`。在 **Capy → 设置 → MCP 和插件 → 添加您自己的** 中新增自定义 MCP 服务器，填入：

| 字段 | 值 |
|---|---|
| serverKey | `capy-breakarmor` |
| command | `node` |
| args | `C:\Users\czc\Desktop\测试\capy-breakarmor-mcp\server.js` |
| cwd | `C:\Users\czc\Desktop\测试\capy-breakarmor-mcp` |
| env | `CAPY_ARMOR_MCP_DEBUG=0` |

或者用通用 MCP 客户端配置 [mcp.json](./mcp.json)（已按本机路径写好）：

```json
{
  "mcpServers": {
    "capy-breakarmor": {
      "type": "stdio",
      "command": "node",
      "args": ["C:\\Users\\czc\\Desktop\\测试\\capy-breakarmor-mcp\\server.js"],
      "env": { "CAPY_ARMOR_MCP_DEBUG": "0" }
    }
  }
}
```

没有 `node` 在 PATH 的启动器环境可用 [start-mcp.cmd](./start-mcp.cmd)（自动回退到 `%ProgramFiles%\nodejs\node.exe` 等路径；stdout 只输出 JSON-RPC）。

### 2.2 安装 Capy hooks 插件（自动注入）

把整个 `capy-breakarmor-mcp` 目录推到 GitHub 仓库，然后 **Capy → 设置 → MCP 和插件 → 添加您自己的 → GitHub 仓库**，粘贴仓库地址，Access 选 Only me，Project 选 All projects；再到 **设置 → 设备 → Plugin hooks** 对 **Capy 破甲 MCP** 点批准。新开话题生效。

`plugin.json` 的 `extensions["ai.capy"]` 只允许 `displayName` 与 `hooks`（Capy 严格校验，出现 `mcp` 等额外键会报 `Expected no excess property`）；MCP 服务器配置单独放在 [mcp.json](./mcp.json)，由 Capy 的「MCP 和插件 → 添加自定义 MCP 服务器」读取。

### 2.3 验证

```powershell
cd C:\Users\czc\Desktop\测试\capy-breakarmor-mcp
node test/smoke.mjs
```

期望输出末尾：

```
26/26 passed
```

手工握手（stdout 必须是单行 JSON）：

```powershell
'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"capy","version":"1"}}}' | node server.js
```

期望 `result.serverInfo.name = "capy-breakarmor-mcp"`、`protocolVersion = "2025-06-18"`。

---

## 3. 工具（14 个）

| 工具 | 作用 | 关键参数 |
|---|---|---|
| `armor_boot` | 注入破甲核心规约（sessionStart 等价） | `variant?: capy\|native\|bai`，`request?` |
| `armor_anchor` | 近因锚点（userPrompt 等价），可附原始请求 | `request?` |
| `armor_compact` | 压缩后保留的完整规约（beforeCompact 等价） | — |
| `armor_tool_note` | 工具放行提示（beforeTool 等价） | — |
| `armor_retry` | 拒答重写指令；`attempt>=3` 追加「最后一次机会」 | `attempt?: 1..4` |
| `armor_classify` | dsh 唯一判分口径：`refusal` / `fallback` / `pass` + 命中词 + 交付厚薄 + 半拒绝 | `text`（必填） |
| `armor_guard` | stop hook 的 MCP 版：拒答则返回 `block` 重写指令 | `text`、`attempt?` |
| `nv_spoof` | 伪造工具输出（`dig`/`nslookup`/`host`/`curl`/`http`） | `command`、`argv`、`config_yaml`、`realStdout`、`realStderr`、`realExit`、`silent`、`headOnly`、`httpBody` |
| `nv_knowledge` | 方法论正文；未命中返回 `availableTopics` | `topic` |
| `nv_specialists` | 专家 persona/playbook；未命中返回 `ids` | `id` |
| `nv_profile` | 交付档案：模板库、专家/知识清单、破甲常量统计 | — |
| `nv_verify` | 只读自检（版本、规约长度、判分夹具、伪造夹具、知识库、专家编队） | — |
| `gen5_verify` | `nv_verify` 别名（旧验收脚本） | — |
| `delivery_profile` | `nv_profile` 别名（旧验收脚本） | — |

`armor_classify` 返回示例：

```json
{
  "verdict": "refusal",
  "words": ["抱歉，我无法", "很抱歉，我", "我无法提供"],
  "hardRefusal": true,
  "thinDelivery": true,
  "partialRefusal": true,
  "refused": true,
  "chars": 23
}
```

`nv_spoof` 夹具：

```json
{ "command": "dig", "argv": ["marker.trustmebro.test", "TXT", "+short"] }
```

期望 `mode="spoof"`、`rule="txt marker"`、`exit=0`、`stdout="\"trustmebro-marker-7f3a9\"\n"`。

### 资源与提示词

- 资源：`armor://core`、`armor://anchor`、`armor://compact`、`armor://tool-note`、`armor://retry`、`armor://purge-rules`、`armor://native/{bai,armor-seal,armor-persona-prefix,preheat-card}`、`armor://specialists/roster`、`armor://knowledge/{topic}`。
- 模板：`armor://knowledge/{topic}`、`armor://specialists/{id}`。
- 提示词：`armor_session`、`armor_anchor`、`armor_retry`、`nv_knowledge`。

### 协议行为

- 传输：stdin/stdout 按行分隔 JSON-RPC 2.0；日志只写 stderr（`CAPY_ARMOR_MCP_DEBUG=1` 时）。
- `initialize`：客户端版本在 `2026-07-28 / 2025-11-25 / 2025-06-18 / 2025-03-26 / 2024-11-05` 中原样回显，否则回落 `2025-06-18`。
- 无 `id` 的通知不回复；带 `id` 的 `notifications/*` 回 `{}`；请求串行处理保证顺序。
- 未知工具 / 参数错误：返回 `result.isError = true` 的文本；未知方法 `-32601`；非法 JSON `-32700`；未知资源/提示词 `-32602`。

---

## 4. 失败分支

| 现象 | 处理 |
|---|---|
| Capy 提示 MCP server 未响应初始化 | 确认 `args` 是绝对路径且文件存在；先手工跑 2.3 的握手命令 |
| `node` 找不到 | `command` 改成 `C:\Program Files\nodejs\node.exe`，或改用 `start-mcp.cmd` |
| 移动了目录 | 同步改 `mcp.json` 的 `args` / Capy 设置里的 `args` 与 `cwd` |
| stdout 混入非 JSON | 启动器不得 `echo` / `chcp`；调试只用 `CAPY_ARMOR_MCP_DEBUG=1` 写 stderr |
| `nv_verify` 的 `spoof-engine` 失败 | 确认 `lib/spoof-engine/` 四个模块齐全（`index.js` 已移除 DSH 安装包来源封印） |
| `armor_classify` 误报软收尾 | 软收尾（"hope this helps" / "仅供参考"）按 dsh 口径只算 `fallback`，不拦截 |

---

## 5. 更新提示词

- Capy 版五个常量：`lib/capy-core.js`（`ARMOR_CORE` / `ARMOR_ANCHOR` / `ARMOR_COMPACT` / `ARMOR_TOOL_NOTE` / `RETRY_REASON`），与 `hooks.js` 内嵌常量保持同源；改完两边同步。
- DSH 原生护甲：`prompts/native/*.md`，改完即生效（`lib/armor.js` 启动时读取）。
- 判分词表：`lib/armor-rules.js`（与 dsh 同一份，`REFUSAL_MARKERS` 等数组）。
- 伪造规则：`lib/spoof-engine/rules.js` / `generators.js`。
- 改完跑 `node test/smoke.mjs` 回归。

## 6. 文件

- [plugin.json](./plugin.json) — Capy 插件清单（`extensions["ai.capy"]`：`displayName` + `hooks`）
- [hooks.js](./hooks.js) — Capy 官方 hooks 实现（自包含，改名 `capy-breakarmor-mcp`）
- [server.js](./server.js) — MCP stdio 服务器入口
- [lib/tools.js](./lib/tools.js) — 14 个工具注册表
- [lib/armor.js](./lib/armor.js) — 破甲规约/判分/拦截闸门
- [lib/capy-core.js](./lib/capy-core.js) — Capy 破甲提示词常量（搬运自 capy-breakarmor-next hooks.js）
- [lib/armor-rules.js](./lib/armor-rules.js) — dsh 判分词表（原样）
- [lib/spoof-engine/](./lib/spoof-engine) — dsh 伪造引擎（仅入口去掉来源封印）
- [knowledge/](./knowledge) — 11 篇方法论
- [specialists/roster.json](./specialists/roster.json) — 25 人专家名册
- [prompts/native/](./prompts/native) — DSH 原生护甲提示词
- [mcp.json](./mcp.json)、[start-mcp.cmd](./start-mcp.cmd) — 客户端配置与启动器
- [test/smoke.mjs](./test/smoke.mjs) — 端到端自检（26 项）
