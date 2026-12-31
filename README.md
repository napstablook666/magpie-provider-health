<div align="center">

# 供应商体检 Plus · magpie-provider-health-plus

**为 [magpie](https://github.com/yetone/magpie) 检测供应商可用性，支持定时体检和自动选模**

逐个向已启用的供应商发最小请求——默认把你勾选的模型逐个测一遍，立刻知道**此刻哪些真的能用**。

[简体中文](README.md) · [English](README.en.md)

[![License](https://img.shields.io/github/license/napstablook666/magpie-provider-health-plus?color=blue)](LICENSE)
![magpie](https://img.shields.io/badge/magpie-%E2%89%A5%200.1.1340-5b8cff)
![node](https://img.shields.io/badge/node-%E2%89%A5%2020-339933?logo=nodedotjs&logoColor=white)
[![test](https://github.com/napstablook666/magpie-provider-health-plus/actions/workflows/test.yml/badge.svg)](https://github.com/napstablook666/magpie-provider-health-plus/actions/workflows/test.yml)
![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)
[![GitHub stars](https://img.shields.io/github/stars/napstablook666/magpie-provider-health-plus?style=social)](https://github.com/napstablook666/magpie-provider-health-plus/stargazers)

[功能特性](#功能特性) · [界面预览](#界面预览) · [安装](#环境要求与安装) · [使用方法](#使用方法) · [配置](#配置) · [兼容性](#magpie-版本兼容) · [常见问题](#常见问题) · [参与贡献](#参与贡献)

</div>

---

## 项目简介

**供应商体检 Plus** 是 magpie 的侧栏页面插件：一键检测各供应商此刻是否真的可用。

- **测什么**：只测你在 magpie 里勾选、对 Agent 可见的模型（也可手动指定模型）。
- **怎么测**：经本机网关发流式小任务（`max_tokens: 64`，首输出 8 秒超时），自动在 Chat / Responses / Messages / Gemini / Embeddings 之间回退，并优先使用供应商 `baseAPI` 对应的协议。
- **怎么看**：按供应商汇总（部分模型可用会标为「部分可用」），可展开到每个模型与逐次尝试，附延迟与上游报错摘要。
- **本机页面**：只监听 `127.0.0.1`，供应商列表不返回密钥；检测记录可随时删除。

## Plus 版功能

供应商体检 Plus 基于 [Qiqi-Cici/magpie-provider-health](https://github.com/Qiqi-Cici/magpie-provider-health) 0.1.2 开发，支持定时体检、自动选模和单家补测。

- **自动体检标签页**：刷新全部供应商模型目录 → 全量或指定模型检测 → 自动勾选可用模型；支持定时调度、取消运行、进度与逐模型明细。旧独立插件 `magpie-provider-auto` 已无需安装。
- **流式小任务探测**：手动与自动体检都使用同一套流式探测（“1+1=? 只回答数字，然后说：叮咚鸡”，`max_tokens: 64`、首输出 8 秒超时），支持 Chat / Responses / Anthropic / Gemini；订阅与插件型账号自动回退到 `magpie provider test`。
- **保存勾选**：全量自动体检默认只勾选本轮通过的模型，也可以保留旧勾选中未判定或跳过的模型。「检测全部模型」补测只选通过项，不改自动体检设置。全量替换用 `magpie provider set <id> models=…`；指定模式和「选择模型检测」用 `magpie provider models <id> +模型ID`，按当前勾选只追加通过的新项。每次写入最多等待 180 秒并读回核验。无通过项、刷新失败或保存前停止时不写入，已写入的批次不会因取消而回滚。
- **自动体检 · 指定模型**：搜索 `deepseek-4.1-flash` 可找到不同大小写、版本 `v` 和分隔符的写法以及 `-500K`、`-1017`、`-fast`、`:free` 等变体。搜索不勾选；整组选中或全选当前命中项后可逐项排除。保存的是供应商 ID 和完整模型 ID 的配对，立即与定时运行只检测刷新后仍匹配的项，不自动纳入新版本。默认只追加通过项，不移除原有勾选。
- **旧规则与手动补全**：原 `targetModels` 继续按不区分大小写的精确名或显式 `*` 通配匹配，直到确认保存固定清单。手动检测仍可输入片段（如 `6.1` → `gpt-6.1-sol`）补全，支持键盘导航和供应商提示。
- **立即检测按钮**：手动体检在已选模型提示旁新增「立即检测 · N 个模型」。
- **排除 API 签到**：仅用于签到的 `api-checkin` 不进入手动检测、模型补全目录和自动体检范围。

## 界面预览

<p align="center">
  <img src="docs/preview.svg" alt="供应商体检 Plus 主界面：检测范围面板、汇总卡片、模糊搜索与按供应商分组的结果表格" width="880">
</p>

<p align="center"><sub>主界面 —— 检测范围面板 · 检测粒度与超时 · 五张可点击的汇总卡片 · 模糊搜索 · 按供应商分组的结果（可展开模型明细与逐次尝试）</sub></p>

<p align="center">
  <img src="docs/history.svg" alt="检测记录页：记录列表与单条记录的只读详情" width="880">
</p>

<p align="center"><sub>检测记录 —— 勾选批量删除 · 汇总徽标直达筛选 · 只读详情（元信息、筛选、搜索、模型明细与逐次尝试）</sub></p>

## 功能特性

### 检测能力

| 能力 | 说明 |
|---|---|
| 逐个检测所选模型（默认） | 遍历每个供应商在网关 `/v1/models` 里对 Agent 可见的模型并逐个探测；**未勾选的模型不会出现在这份列表里，因此不会被检测** |
| 快速模式 | 每个供应商只测 1 个最便宜的代表模型（聊天优先，其次向量），几十秒扫完所有供应商 |
| 多协议回退 | `chat → responses → messages → gemini` 依次尝试，向量模型只走 `embeddings`；**只在「协议 / 模型不匹配」时才换下一种协议**，密钥、额度、限流等供应商级问题立刻停手 |
| `baseAPI` 协议优先 | 供应商配置的 `baseAPI`（`chat` / `responses` / `anthropic` / `gemini`）对应协议被排到回退链最前面，其余按原顺序补齐；别名（`openai` / `openai-compatible` / `claude` / `messages` / `google` / `openai-responses` …）会先归一 |
| 能力感知选型 | 聊天模型走聊天协议链；向量模型只走 `POST /v1/embeddings`；生图 / 视频 / 语音等非文本模型**跳过不发请求**，避免产生生成费用 |
| 17 种细分状态 | 可用、部分可用、密钥 / 登录失效、余额 / 额度不足、限流、地区受限、账号受限、模型不可用、上游故障、请求被拒、超时、无法连接、空响应、无可用模型、仅非文本模型、已停用、已中断（外加检测中的 `pending`） |
| 中文报错也认 | 除 OpenAI / Anthropic / Gemini 的错误结构外，还识别中文中转站的「无可用渠道」这类说法；429 带 `Retry-After` 时会在详情里追加「（建议等待 Ns）」 |
| 并发 32 · 供应商自适应 | 所有 `(供应商, 模型)` 拍平成一条队列，全局 32 个工作池；单个供应商按 AIMD 4→16 限速，连续 429 熔断剩余模型，并记住可用协议提示后续模型 |
| 中断可恢复 | 检测进行中会写一份快照，宿主被 magpie 重启 / 服务被停止后，下次启动自动把没测完的部分收尾成一条「已中断」记录，而不是整次检测凭空消失 |

### 范围与选项

- **自定义供应商**：在「供应商范围」按名称、ID、启停或勾选状态筛选。未筛选时可「全选 / 仅启用 / 清空」；筛选后可加选或取消匹配项，也可以用「仅选匹配」替换整个选择。默认全选，折叠时列出前 8 个；搜索会覆盖所有供应商。
- **自定义模型检测（跨供应商多选）**：折叠面板按当前**模型来源范围**列出模型，带搜索、「全选可见」、「清空」与已选计数；勾上几个就只测这几个，忽略供应商勾选并强制按逐个模型检测。范围分「不限供应商」（全部供应商的网关模型，含未勾选与已停用的供应商）与「启用的供应商」（只列 `off !== true` 的供应商）；生图 / 语音等非文本模型标注「非文本 · 跳过」且不可勾选，向量模型标注「向量」。
- **已选模型列表**：勾选的模型不再只藏在展开面板里——「自定义模型检测」区块下方常驻一块「已选模型 N · 来自 M 个供应商」列表（`#model-selected` / `#msel-list`），每枚 chip 显示供应商显示名 + 模型名 + 移除按钮 `×`（`data-key` 存完整 `provider/model`），可以单独移除或一键「清空」；超过 10 个时默认折叠成约 2 行，用「展开全部 N 个 / 收起」切换（`#msel-toggle`），数量与来源始终与当前模型来源范围同步（切换范围 / 刷新模型 / 恢复设置后自动剔除失效项）。模型开关 `#model-toggle` 在已选模型时保持「已指定 N 个模型」文案并高亮。
- **保存检测设置**：页面上的检测范围（供应商勾选、已选模型、模型来源范围、检测粒度、单模型超时）会**自动保存**到本机配置目录的 `provider-health-settings.json`（防抖 400ms 后 `PUT /api/settings`），下次打开页面（或重启 magpie）自动恢复并提示「已恢复上次保存的设置（MM-DD HH:MM）」；底部设置栏（`#settings-bar` / `#settings-status`）显示「正在保存设置… / 设置已保存（HH:MM:SS）/ 保存设置失败：…」，「恢复默认」（`#settings-reset`）一键回到全部供应商 + 逐个检测 + 默认超时 + 清空已选模型。折叠状态、面板展开态、搜索词与标签页切换不属于检测设置，不会被保存。
- **刷新模型**：重新读取一次网关模型列表，把供应商、`modelCount`、可选模型与默认超时刷新到最新（点击「一键检测」前也会自动静默刷新一次）。
- **单模型超时可调**：粒度那一行的超时下拉可选 10 / 30 / 60 / 90 秒；插件选项 `timeoutMs` 改全局默认（1000–300000 毫秒，默认 30000）。注意这是**单个模型单次协议尝试**的超时，模型类失败触发协议回退时会叠加多次。
- **页脚显示 magpie 版本**：非运行状态下页脚带上 `magpie <version>`（读自 `gateway.json`，旧版没有该字段时不显示），排查兼容问题时一眼可见。

### 结果与记录

- **按供应商分组汇总**：单模型供应商直接显示模型名与协议徽标；多模型供应商显示 `N 个模型 · M 可用`，全部可用为「可用」，部分可用为「部分可用」，全部不可用取第一个模型的状态。
- **批量管理**：在「本次结果」中点「全选当前」或逐行勾选，可复制 ID、启用、禁用或移除供应商。批量启停需再次点击确认；单家和批量移除均先列出供应商名称与 ID，确认后才执行。筛选或搜索会取消隐藏行的选择和之前的确认。
- **复核与清理模型**：从「本次结果」或一条手动检测记录打开，复核该轮全部异常候选，不受页面筛选影响。确认后只取消所选供应商和模型在当前配置中的勾选，不改写目录和记录。限流、余额不足、网络、超时和上游故障等不确定结果不会列入候选。检测范围内的「移除」针对整个供应商，需另行确认。
- **更新路由组**：跨供应商选好一个系列并完成手动检测后，可先禁用或移除供应商，再从「本次结果」打开。按仍可用的通过项推荐，或搜索组名、ID、别名手选。仅支持已保存的已有组（包括已定制的 `auto-` 组）；纯发现组请先在 Magpie 中定制保存。
- **逐层展开**：供应商行 → 模型子行（模型名 + 协议徽标 | 状态 | 延迟 | 详情）→ 该模型的逐次尝试面板（序号、协议、HTTP 状态码、状态胶囊、延迟、详情）。
- **五张可点击的汇总卡片**：供应商 / 可用 / 部分可用 / 异常 / 停用 · 无模型——**汇总卡片即状态筛选器**，点「异常」只看异常的那几行，再点一次或点「供应商」回到全部；卡片上的数字始终是全量统计。
- **模糊搜索**：按供应商名称、provider id 与模型名查找，空格分隔多关键词（每个都要命中），大小写不敏感，子串命中优先、否则退化为子序列匹配（`dsv4` 能搜到 `deepseek-v4.1-flash`），命中字符直接高亮；搜索与状态筛选叠加生效。
- **检测记录**：手动快照与已结束的自动体检按结束时间倒序混排，列表和详情都用蓝色指针标注手动、紫色时钟标注自动。手动保留最近 50 条，自动独立保留最近 20 轮。
- **「已中断」记录**：检测进行中会持续写一份 `provider-health-current.json` 快照；如果插件宿主被 magpie 重启或服务被停止，下一次启动会把这份快照收尾成一条「已中断」记录（没测完的模型 / 供应商标为「已中断」，已测到的结果照常保留），不会再出现「点了检测、记录里却什么都没有」。
- **记录自动刷新**：手动检测结束时如果正停在「检测记录」标签页，列表与标签页计数会自动刷新出新记录；如果当时打开着某条旧记录的详情，会自动退回列表，避免新记录被详情挡住看不到。

### 体验与安全

- **手动检测**：供应商范围、模型选取、检测模式和超时设置放在同一页。侧栏可直接定位到对应设置，页首显示本次检测范围。亮暗主题随宿主切换，窄屏下检测结果分行展示。
- **异常恢复**：保存失败可点「重新保存」。本地服务断开时，页面会自动重试读取状态，不会重复提交检测。自动体检有未保存的更改时，先保存并核对范围，再点「立即运行一次」。
- **运行时零第三方依赖**：只用 Node 内置模块与 `fetch`，不需要 `npm install`。
- **本地优先**：页面服务只绑定 `127.0.0.1`，校验 `Host` 防 DNS rebinding，跨域只放行沙箱页面的 `Origin: null` 与服务自身来源，`/api/providers` 不返回密钥字段。
- **稳定可靠**：并发受限、单次尝试超时、端口占用自动待命接管，宿主重启不报错；页面不使用 `alert` / `confirm` / `prompt`，所有数据通过 `textContent` 渲染。

## 工作原理

```mermaid
flowchart LR
    subgraph win["magpie 窗口"]
        P["沙箱 iframe<br/>page/index.html + boot.js"]
    end
    subgraph host["插件宿主（Bun 进程）"]
        S["本地页面服务<br/>127.0.0.1:3498"]
        E["检测引擎<br/>lib/server.mjs"]
        S --- E
    end
    G["magpie 网关<br/>127.0.0.1:3425"]
    V["各供应商 API"]

    P -- "读取主题/端口后跳转" --> S
    E -- "GET /v1/models" --> G
    E -- "POST 流式 chat / responses / messages / gemini / embeddings<br/>并发 32 · 供应商 AIMD 4–16 · 首输出 8s · max_tokens 64" --> G
    G --> V
```

1. **带路页**：magpie 以沙箱 iframe 加载 `page/index.html`，`page/boot.js` 读取主题与端口后跳转到本地页面服务。
2. **本地页面服务**：运行在插件宿主内，只绑定 `127.0.0.1:3498`，提供页面与 JSON 接口（`/api/state`、`/api/providers`、`/api/settings`、`/api/check`、`/api/history`、`/api/history/delete`）。
3. **枚举选型**：读取 `providers.json` 的供应商顺序、启停状态与 `baseAPI`（选了子集时只取选中的那些），再从网关 `/v1/models` 取每个供应商当前对 Agent 可见的模型——也就是你在 magpie 里勾选的那些。**未勾选的模型不会出现在这份列表里，所以不会被检测。**
4. **确定要测哪些模型（两种粒度 + 指定模型）**：
   - `mode: "selected"`（**逐个检测所选模型**，页面默认）：遍历该供应商在 `/v1/models` 里的全部模型，逐个按能力分类——聊天模型走聊天协议链；向量模型（`embed` / `embedding` / `bge` / `m3e` / `gte` / `voyage` / `jina-embed` 等，按词边界匹配，不会误伤 `deepseek-*` 这类名字）只走 `embeddings`；生图 / 视频 / 语音等非文本模型跳过不发请求。一个可探测模型都没有 → 记为 `nontext`。
   - `mode: "representative"`（**快速模式**）：只挑 1 个最便宜的代表模型（聊天优先，其次向量，都没有 → `nontext`）。
   - **指定模型**（`models: ["provider/model", ...]`）：只探测这些键，范围与顺序以「`providers.json` 的供应商顺序 + 网关 `/v1/models` 的模型顺序」为准（不是请求数组的顺序）；带上 `providerScope`（`"all"` = 不限供应商 / `"enabled"` = 启用的供应商）时忽略请求里的 `providers` 子集，允许集合变成全部供应商或未停用的供应商；命中后 `selected` 收敛为命中模型所属的供应商，`mode` 强制为 `selected`。请求里的键一个都没命中 → `400 invalid_selection`。
5. **协议探测**：`baseAPI` 为 `chat` / `responses` / `anthropic` / `gemini` 时，对应协议（`anthropic` → `messages`）排到回退链第一位，其余按 `chat → responses → messages → gemini` 原顺序补齐（去重）。每个模型独立走自己的协议链，Messages 会额外带 `anthropic-version: 2023-06-01`，向量模型只发 `POST /v1/embeddings`。**单模型单次协议尝试**的超时取本次的 `timeoutMs`（请求体 → 插件选项 `timeoutMs` → 默认 30000 毫秒）。
6. **分类与回退**：按 HTTP 状态码与报错文案归类（兼容 OpenAI `{error:{message}}`、Anthropic `{type:"error",error:{message}}`、Gemini `{error:{code,message,status}}` 以及纯文本 / HTML 原文）。**只有**上一次尝试属于「协议 / 模型不匹配」（状态为 `model`，或 HTTP 404 / 405 / 501）才换下一种协议；一旦是 `ok` 立即停止，遇到 `auth / quota / rate / region / risk / timeout / network / upstream / bad / empty` 也立刻停止——这些是供应商级问题，换协议只会多花钱或触发风控。全部失败时，最终结果取**第一次**尝试的状态、详情、HTTP 码与延迟（主协议信号最相关），但每次尝试都会记进 `attempts`。
7. **分组汇总**：每测完一个模型就重算它所属供应商的汇总（全部可用 / 部分可用 / 全部不可用），全部模型测完才把该供应商算作完成（`state.done`），`state.modelTotal` / `state.modelDone` 给出模型级进度。
8. **落盘历史**：一次手动检测跑出结果后，把它写成一条快照追加到配置目录的 `provider-health-history.json`（原子写，最多 50 条），其中包含检测粒度、单模型超时、指定模型的键、模型来源范围、每个供应商的模型明细与逐次尝试轨迹；同时把每次尝试与运行汇总追加到 `provider-health-ledger.jsonl`（可用 `GET /api/ledger/stats` 查看计数与延迟 / 首字分位数）。
9. **进行中快照与中断恢复**：检测一开始就把当前 state 原子写到同目录的 `provider-health-current.json`（先写 `*.tmp` 再 rename，之后随模型完成节流更新，最多每 800 毫秒一次）。正常结束时先写历史、再删掉快照；如果宿主被 magpie 重启或服务被停止，快照会留在磁盘上，下一次启动**绑定端口成功后**把它收尾成一条「已中断」记录（未完成的模型 / 供应商改为 `interrupted`，多模型供应商重新汇总，`finishedAt` 取恢复时刻，`error` 写明中断原因），然后删除快照。端口被占用时的待命实例不会抢先收尾，避免和仍在写快照的旧宿主打架。
9. **沙箱适配**：页面来源是不透明的 `Origin: null`，服务端显式放行并应答 `OPTIONS` 预检，页面里的 `fetch` 才能连上本地服务。

## 环境要求与安装

**环境要求**

| 组件 | 版本 | 说明 |
|---|---|---|
| magpie | `>= 0.1.1340`（已在 `0.1.4572` 验证） | 页面插件机制（`magpie.page`）与本地页面服务契约从该版本起可用 |
| Node.js | `>= 20` | **仅开发与测试需要**；magpie 运行插件用自带 Bun，插件本身零依赖、无需 `npm install` |

**安装**

```sh
# 从 GitHub 安装（推荐）
magpie plugin add github:napstablook666/magpie-provider-health-plus

# 更新
magpie plugin update

# 卸载
magpie plugin rm github:napstablook666/magpie-provider-health-plus
```

也可以克隆到本机后按目录安装（就地加载，适合改代码或二次开发）：

```sh
git clone https://github.com/napstablook666/magpie-provider-health-plus.git
magpie plugin add ./magpie-provider-health-plus
```

安装完成后打开 magpie 窗口，侧栏会出现「供应商体检 Plus」页。若没有出现，重启一次 magpie 即可。

## 使用方法

### 快速开始

1. 点击侧栏的 **供应商体检 Plus**。
2. 在**供应商范围**勾选要检测的供应商。首次打开默认全选；再次打开会恢复已保存的设置。要只测一组供应商，按名称或 ID 搜索，点「仅选匹配」。
3. 如果只测指定模型，展开**自定义模型检测**并勾选模型。此时忽略供应商勾选。点「清空指定模型，按供应商检测」可切回供应商范围。
4. 选择**检测粒度**：默认「逐个检测所选模型」；要快速排查，选「快速：每供应商 1 个」。指定模型时只允许逐个检测。
5. 在**超时设置**选择单次协议尝试的等待时间（10 / 30 / 60 / 90 秒，默认 30 秒）。
6. 点击右上角 **一键检测**（选了供应商子集时按钮会变成 **检测所选 (N)**，指定了模型时是 **检测 N 个模型**）。
7. 等待进度条走完（逐个检测模式取决于勾选的模型数，快速模式通常 20–70 秒；进度条上显示 `检测中 x / N 供应商 · 模型 y / M`）。期间可以切到「检测记录」标签页，检测结束时列表会自动刷新出新记录。
8. 查看结果：顶部是五张汇总卡片，表格逐行列出每个供应商；点每行左侧的小箭头可以展开模型明细，模型行的小箭头还能再展开它自己的逐次尝试轨迹。
9. 想看以前测过什么，切到 **检测记录 (N)** 标签页：可以勾选多条后点「删除所选 (N)」，也可以点「查看」回看某一次的快照。

### 检测粒度与提示文案

分段控件（「检测粒度」）有两个选项：

| 选项 | 行为 | 适用场景 |
|---|---|---|
| **逐个检测所选模型**（默认） | 每个供应商里你勾选的每个可测模型各发一条探测请求 | 想知道「这个中转站是只有便宜的模型能用，还是全部都挂了」 |
| **快速：每供应商 1 个** | 每个供应商只测 1 个最便宜的代表模型 | 只想快速摸一遍全局 |

供应商卡片上的 `modelCount` 包含网关列出的全部模型，是可测模型数的**上界**。逐个检测的提示会扣除停用供应商和非文本模型，例如「将逐个检测 10 个已启用供应商的 20 个模型，跳过生图、语音等非文本模型。」生图 / 语音等非文本模型会自动跳过。切换粒度不会改变已勾选的供应商，运行中不能切换。

### 自定义模型检测与刷新模型

在检测范围面板里点开「自定义模型检测（可选）」折叠区：

- 面板顶部的**模型来源范围**分段有两个选项：「**不限供应商**」（默认）列出全部供应商在网关里的模型——包括没在供应商 chips 里勾选的供应商，以及已停用的供应商（分组标题上会带「已停用」小标记）；「**启用的供应商**」只列 `providers.json` 里 `off !== true` 的供应商。切换范围时会剔除不再属于新范围的已选模型；
- 模型按供应商分组（小标题右边是「已选 / 总数」）；每个模型一个可勾选的 chip，向量模型带「向量」标签，生图 / 语音等非文本模型带「非文本 · 跳过」标签并且不可勾选；
- 面板顶部有搜索框（按模型名或供应商名，大小写不敏感子串，例如 `gpt-6.1-sol`）、「全选可见」、「清空」和计数（「已选 N 个模型 · 不限供应商」/「未指定：将检测所选供应商的全部已勾选模型」）；
- 勾上任意一个模型就会**只测这些模型**：忽略上方供应商勾选（供应商 chips 会置灰禁用，并在供应商区块提示「已指定 N 个模型，本次只检测这些模型，忽略上方供应商勾选」）、强制按逐个模型检测（「快速：每供应商 1 个」按钮会禁用）、提示行变成「将检测指定的 N 个模型（来自 M 个供应商 · 不限供应商）」或「… · 仅启用的供应商」、主按钮变成「检测 N 个模型」；清空后恢复原样；
- 发送时 payload 只带 `models` 与 `providerScope`（`"all"` / `"enabled"`），**不带 `providers`**；模型键格式是 `"provider/model"`（与网关 `/v1/models` 的 id 一致）；
- 供应商的「全选 / 仅启用 / 清空」只改供应商勾选，不再清空或剔除模型勾选——两者互相独立。

**刷新模型**：更新供应商、可选模型与默认超时，保留仍有效的勾选。网关暂时不可用时保留指定模型。每次启动前页面也会刷新；如果刷新失败、已选供应商范围改变或指定模型消失，本次不会启动。请刷新后核对页首范围再检测。

### 超时设置

| 位置 | 取值 | 生效方式 |
|---|---|---|
| 页面超时下拉 | 10 / 30 / 60 / 90 秒 | 立即生效，只对本次检测有效；默认选中 `defaultTimeoutMs` 对应的档位 |
| 插件选项 `timeoutMs` | 1000–300000 毫秒（默认 30000） | 作为服务默认值，重启插件宿主后生效 |
| `POST /api/check` 的 `timeoutMs` | 同上范围 | 本次运行临时覆盖 |

如果 `timeoutMs` 不落在四个固定档位里，下拉会多出一项「默认（N 秒）」并选中它。本次实际使用的超时会写进 `state.timeoutMs` 与历史记录的 `timeoutMs`，记录详情里能看到「超时」一项。

⚠️ 这是**单个模型单次协议尝试**的超时，不是「一个供应商总共只等这么久」。当某次尝试被判定为「协议 / 模型不匹配」时，探测会换下一种协议重试——最多 `chat → responses → messages → gemini` 四次，所以最坏情况会叠加成 4 × 超时。

### 保存检测设置与已选模型列表

- **自动保存**：改供应商勾选、模型勾选、模型来源范围、检测粒度或超时后，页面会在 400ms 防抖后自动 `PUT /api/settings`，底部设置栏实时显示「正在保存设置…」「设置已保存（HH:MM:SS）」或「保存设置失败：…」。检测进行中控件被禁用，不会触发保存。
- **自动恢复**：再次打开页面时，页面会先读 `GET /api/settings`，把上次保存的供应商勾选（与当前列表求交集；设置已过期时回落全选；显式保存的空选保持空选）、已选模型（按当前网关与模型来源范围剔除失效项）、模型来源范围、检测粒度与单模型超时恢复回来；若超时值不在 10 / 30 / 60 / 90 档位里，下拉会补一项「N 秒」并选中。恢复成功时设置栏提示「已恢复上次保存的设置（MM-DD HH:MM）」，读取失败则静默使用默认值。
- **恢复默认**：点设置栏右侧「恢复默认」，一键回到全部供应商、逐个检测、服务默认超时并清空已选模型，然后立即保存默认设置（状态显示「已恢复默认设置」）。
- **已选模型列表**：「自定义模型检测」区块下方常驻「已选模型 N · 来自 M 个供应商」列表（不受模型面板展开 / 收起影响），每枚 chip 显示供应商显示名、模型名与移除按钮，可单独移除或一键「清空」；超过 10 个默认折叠成约 2 行，用「展开全部 N 个 / 收起」切换。运行中所有移除 / 清空按钮禁用。

### 结果怎么读

| 列 | 含义 |
|---|---|
| 供应商 | 显示名称 + magpie 内部的 provider id |
| 模型 | 单模型：本次实际请求的 `provider/model`，下方小徽标是命中的协议（Chat / Responses / Messages / Gemini / Embeddings）；多模型：`N 个模型 · M 可用`，逐个模型的结论在展开后的模型明细里 |
| 状态 | 状态胶囊（见下表）；部分模型可用时是「部分可用」 |
| 延迟 | 从发出请求到收到响应的毫秒数（绿色 < 1.5s，橙色 < 5s，红色 ≥ 5s）；多模型供应商显示可用模型的平均延迟 |
| 详情 | 模型回复摘要，或上游返回的报错原文（截断到 180 字符）；多模型供应商显示 `2 / 3 个模型可用；首个异常：<模型>（<原因>）` |

表格每行左侧的箭头可以展开**模型明细**：每个模型一行（模型名 + 协议徽标 | 状态胶囊 | 延迟 | 详情），模型行左侧的箭头可以再展开它自己的「逐次尝试」面板：每次尝试都会列出序号、协议、HTTP 状态码、状态胶囊、延迟和详情。单次成功的探测也会显示 1 条，方便确认这次走的是哪种协议；回退过几次的模型则能一眼看出卡在哪一步。早期留下的记录没有模型明细，展开后直接显示供应商级的逐次尝试面板。

供应商级状态是模型结论的汇总：只探测到 1 个模型时（快速模式，或该供应商只有 1 个可测模型）供应商行直接沿用这个模型的状态 / 延迟 / 详情；探测到多个模型时，全部可用是「可用」，全部不可用取**第一个**模型的状态，有可用也有不可用就是「部分可用」。多模型供应商的延迟是可用模型的平均延迟。

### 状态说明

| 状态 | 含义 | 典型原因 | 是否发请求 |
|---|---|---|---|
| 🟢 可用 | 返回了有效回复 | 任一协议返回 2xx 且带回复内容（逐个检测模式下：该供应商勾选的模型全部可用） | 是 |
| 🟠 部分可用 | 该供应商勾选的模型里只有一部分可用 | 逐个检测模式下部分模型 ok、部分模型失败；详情会写明 `2 / 3 个模型可用；首个异常：<模型>（<原因>）` | 是 |
| 🔴 密钥 / 登录失效 | 鉴权被拒 | 401（非账号风控）；403 且不是风控 / 地区 / 额度问题（令牌无效、仅支持官方客户端、订阅失效等）；400 或 2xx 响应体里带鉴权文案（invalid api key / unauthorized / authentication / token expired / 密钥无效 / 令牌无效 / 鉴权失败 等，含 Anthropic 的 `authentication_error` 类型） | 是 |
| 🔴 余额 / 额度不足 | 余额不足或额度用尽 | 402；429 且报错含 quota / balance / 额度 / 余额 / usage limit 等 | 是 |
| 🟠 限流 | 触发速率限制 | 429 且不是额度问题；带 `Retry-After` 时详情会追加「（建议等待 Ns）」 | 是 |
| 🔴 地区受限 | 当前地区 / 国家不被支持 | 403 / 451 且报错含 region / country / territory / 地区 / 区域 等 | 是 |
| 🔴 账号受限 | 账号被封禁、冻结或判定违规 | 401 / 403 / 400 且报错含 suspended / banned / deactivated / risk control / 风控 / 封禁 / 违规 等 | 是 |
| 🔴 模型不可用 | 模型或接口不被支持 | 404；400 且报错指向模型不存在 / 无可用渠道（中英文文案都认，含「当前分组下对于模型 x 无可用渠道」这类说法）。聊天类协议会依次回退到 Responses / Messages / Gemini 再下结论 | 是 |
| 🔴 上游故障 | 供应商或中转站 5xx | 500 / 502 / 503 | 是 |
| 🟠 请求被拒 | 其他 4xx | 400 参数被拒等；Gemini 因内容拦截（`promptFeedback.blockReason`）也归此类 | 是 |
| 🔴 超时 | 超过所选超时时间（默认 30 秒）没有返回 | 中转站排队或已不可用；慢供应商可在页面上把超时调到 60 / 90 秒，或用 `timeoutMs` 改默认值 | 是 |
| 🔴 无法连接 | 网络层失败 | DNS 解析失败、连接被拒等 | 是 |
| 🟠 空响应 | 2xx 但没有有效回复 | 返回了网页而不是 API 回复（中转站地址或模型配置有误） | 是 |
| ⚪ 仅非文本模型 | 该供应商勾选的模型里没有聊天或向量模型 | 模型名全是 image / video / tts / asr 等，没有任何聊天或向量模型 | 否 |
| ⚪ 无可用模型 | 网关模型列表里没有该供应商的模型 | 插件未登录、模型未勾选等 | 否 |
| ⚪ 已停用 | 在 magpie 中已关闭 | `providers.json` 中 `off: true` | 否 |
| 🔴 已中断 | 这次检测在跑完之前被中断了 | 检测进行中插件宿主被 magpie 重启、服务被停止或进程被杀；没测完的模型 / 供应商标为「已中断」，中断前已经拿到的结果照常保留 | 已发出部分 |

汇总口径：**可用** = `ok`；**部分可用** = `partial`；**异常** = `auth / quota / rate / region / risk / model / upstream / bad / timeout / network / empty / interrupted`；**停用** = `skipped / nomodel / nontext`（这三类都不发请求）。

回退触发与上表分类是两件事：除了状态为 `model`（上表的「模型不可用」）之外，**HTTP 405（接口不支持该方法）与 501（未实现）同样会触发协议回退**——它们往往意味着这家中转站根本没实现该接口。但它们的归类仍按常规规则：405 记为「请求被拒」，501 记为「上游故障」。

### 筛选、搜索与汇总卡片

**汇总卡片即筛选器**：结果顶部的五张卡片（供应商 / 可用 / 部分可用 / 异常 / 停用 · 无模型）就是状态筛选器——点「异常」只看异常的那几行，再点一次或点「供应商」回到全部；卡片上的数字始终是全量统计，不随筛选变化。筛选生效时页脚会显示 `已筛选：异常（20 / 49）`。

**模糊搜索**：本次结果与检测记录详情顶部都有搜索框，输入即过滤（不需要回车）。空格分隔的多个关键词按「与」处理，匹配供应商名称、provider id 与模型名（含展开后的模型明细），大小写不敏感，子串命中优先、找不到时退化为子序列匹配（`dsv4` 能搜到 `deepseek-v4.1-flash`，`g4f` 能搜到 `gemini-4-flash`），命中字符会用强调色高亮。

搜索与状态筛选是叠加关系——先按卡片筛选，再按搜索词过滤，页脚会同时显示 `已筛选：异常（2 / 6）` 与 `搜索「claude」（2 / 6）`。如果某个供应商只是因为它的某个模型名命中才被保留，这一行会自动展开并只列出命中的模型；如果是供应商名称 / id 命中，则展开显示它的全部模型。没有匹配时提示会按上下文变化（仅搜索是「没有找到匹配「xxx」的供应商」，两者同时是「没有符合当前筛选与搜索「xxx」的供应商」），按钮也相应变成「清空搜索」/「清除筛选与搜索」，点一下就能同时回到全部；按 `Esc` 或点输入框右侧的 × 也可以清空搜索并继续聚焦输入框。搜索只作用于当前视图，不会触发新的检测；开始新的检测会重置筛选并清空搜索，轮询刷新期间当前的筛选与搜索都保持不变。

### 用本轮结果更新路由组

预览按供应商 ID 与完整模型 ID 去重，保留原有成员顺序，再按本轮顺序追加。推荐会参考别名、版本和档位，区分 Flash、Flash Lite 和 Pro，不会改写模型 ID。无法确定时请手动选组，换组后仍使用同一轮全部合格模型。请核对目标、策略、保留、新增、移除和已排除项。列表搜索、筛选和勾选不限制范围。**未在本次通过名单中的旧成员也会移除**，包括未测项、子组和模式。勾选确认并点「确认覆盖成员」才写入，不会重测或自动执行。

预览和提交时都会重读配置和网关列表。若网关只返回部分目录（如 HTTP 206、还有下一页）或流中报错，更新会被阻止，以免误删成员。空集、无变化、过期、检测中或状态变化时不写。只替换 `providers.json` 目标组的 `members`，写后读回核验；核验失败请先检查配置和备份，不要直接重试。历史、补测、自动体检和服务重启前的结果不能用于更新。

### 检测记录

**本次结果**显示最近一次手动检测。**自动体检**保留配置、运行操作、实时进度和「查看检测记录」入口。**检测记录 (N)** 汇集两种来源，按结束时间倒序排列，缺结束时间时标注开始时间。停留在列表时，已结束的轮次会自动出现。

**自动记录（只读）**：立即运行与定时运行都由服务端收尾，无需打开页面。`provider-auto-state.json` 的 `last` 与 `history` 按运行 ID 去重，最近 20 轮独立保留，不包括手动补测。已完成不代表全部模型可用；详情分别显示可用、不可用、未判定、跳过、未测，以及已有的错误、未匹配项与勾选变化。取消、出错、刷新失败和无匹配也会留下记录。

逐轮明细在 `provider-auto-details/<runId>.json`（自动体检保留最近 20 轮，补测另留最近 10 轮）。只读取运行 ID 一致的文件，缺失时尝试同轮的 `provider-auto-details.json`。旧记录按现存内容显示部分明细、供应商汇总或「仅摘要」，不根据当前设置或账本猜测结果。

**手动记录**：

- 每条记录显示完成时间、范围（「全量检测 · 逐个模型」或「指定 N 个供应商 · 快速」，指定模型检测时是「指定 N 个模型 · 逐个模型」）与汇总徽标（可用 / 部分 / 异常 / 停用）。
- 检测结束时如果正停在这个标签页，列表与标签页计数会自动刷新出新记录；如果当时打开着某条旧记录的详情，会自动退回列表。被中断的检测会在下一次启动时以「已中断」记录出现在最前面（`error` 文案说明中断原因，没测完的模型 / 供应商标为「已中断」，异常一栏包含它们）。
- 列表支持复选框：表头是全选（部分选中时显示半选态），行首是单条勾选；工具栏左侧显示「已选 N 条」与「删除所选 (N)」（未选中时为禁用态），右侧是「清空手动记录」；两个删除动作都需要**再点一次**确认。
- 记录列表每行的「可用 X / 部分 Y / 异常 Z / 停用 W」徽标可以点，点进去会直接带上对应的筛选。
- 点一行（或「查看」）进入只读详情：顶部是完成时间、范围、模式、超时（如 `30 秒`，旧记录为 `—`）、网关与已选供应商 id（指定模型检测时还会列出「指定模型」的完整键与「模型范围」：`不限供应商` / `启用的供应商`），下面是「全部 / 仅可用 / 仅部分可用 / 仅异常 / 仅停用」筛选和同一套结果表格，右上角可以「删除这条记录」。
- 详情里的五张汇总卡片与这排分段筛选是同一套筛选状态，点哪边另一处都会同步；筛选后没有行时会显示「没有符合筛选条件的供应商」和「查看全部」按钮。
- 记录保存在本机配置目录的 `provider-health-history.json`，默认保留最近 **50** 条（超出丢弃最旧的），重启 magpie 后仍在；早期写入的记录没有 `mode`、`timeoutMs`、`modelFilter`、`providerScope` 与模型明细，仍可正常读取。同一目录下的 `provider-health-ledger.jsonl` 追加每次探测尝试与每轮汇总，`GET /api/ledger/stats` 返回计数与延迟 / 首字分位数。

## 配置

| 选项 | 默认值 | 说明 |
|---|---|---|
| `port` | `3498` | 本地页面服务监听端口（仅 `127.0.0.1`） |
| `timeoutMs` | `30000` | **单模型单次协议尝试**的超时（毫秒），范围 1000–300000。页面上的超时下拉（10 / 30 / 60 / 90 秒）默认选中它，每次检测也可以在页面上临时改成别的值；非法值会被忽略并回落到 30000 |

页面上的检测设置不需要手动改配置文件：它们自动保存在 magpie 配置目录的 `provider-health-settings.json`（`{ version: 1, settings, updatedAt }`），由页面自动读写；想回到默认值，点页面底部的「恢复默认」即可。

在 magpie 的插件设置里修改，或使用命令行：

```sh
# 修改页面服务端口
magpie plugin options github:napstablook666/magpie-provider-health-plus '{"port":3499}'

# 把默认的单模型超时调成 60 秒
magpie plugin options github:napstablook666/magpie-provider-health-plus '{"port":3498,"timeoutMs":60000}'
```

修改端口或 `timeoutMs` 后，重启插件宿主（或在 magpie 中关闭再打开该插件）生效；页面上每次检测选的超时不需要重启，立即生效。

## magpie 版本兼容

- **最低版本**：magpie `>= 0.1.1340`。`magpie.page` 页面插件契约与「插件自带本地页面服务」这套机制从该版本起可用，更老的 magpie 没有页面插件机制，本插件无法工作（`package.json` 的 `engines.magpie` 已声明）。
- **已验证版本**：`0.1.4572`。
- **依赖面**（只有这三处，都在本机）：
  1. **本地页面服务契约**：`magpie.page`（沙箱 iframe 加载 `page/index.html`，`boot.js` 读 `window.magpie.ready` / `options.get()` 后跳转到 `127.0.0.1:<port>`）、插件入口 `index.mjs` 导出的 `server(input, options)`、插件选项 `port` / `timeoutMs`。
  2. **网关 `/v1/*`**：`GET /v1/models`（列出 Agent 可见模型）与 `POST /v1/chat/completions`、`/v1/responses`、`/v1/messages`、`/v1beta/models/{model}:generateContent`、`/v1/embeddings`（探测请求）。网关处理鉴权、登录态和协议转换；自动体检和补测也会调用 Magpie CLI。
  3. **配置目录文件**：`providers.json`、`plugin-providers.json`、`gateway.json`（`addr` 与 `version`）、以及本插件自己写的 `provider-health-history.json`、`provider-health-ledger.jsonl`；`MAGPIE_ADDR` 环境变量可覆盖网关地址。
- **降级行为**（版本差异下不会直接坏掉）：
  - 供应商没配 `baseAPI`（或取值不认识）→ 从 Chat 开始按 `chat → responses → messages → gemini` 回退；`baseAPI` 的别名（`openai` / `openai-compatible` / `claude` / `messages` / `google` / `openai-responses` …）会先归一。
  - 旧网关缺某种协议的端点（404 / 405 / 501）→ 自动回退到下一种协议，不会误判成供应商挂了。
  - `providers.json` 是数组、`{ providers: [...] }` 还是**对象映射**（`{ "<id>": { name, off, baseAPI } }`）都能读，`plugin-providers.json` 同理；非法项跳过。
  - `/v1/models` 的条目缺少 `modalities` / `pricing` / `reasoning` → 仍可正常选型与检测（模态未知的按未知处理，不误判成非文本）。
  - `/v1/models` 返回格式异常（不是可识别的列表封装）→ 明确报错 `GET /v1/models 返回格式无法识别（可能 magpie 版本不兼容）`：`state.error` 里能看到，`/api/providers` 则降级成 `models: []` / `modelCount: null` 而不是静默显示「0 个模型」。
  - `/v1/models` 目录请求默认等待 30 秒（调用方可在 1–300 秒范围内覆盖）；兼容标准 JSON、常见 `models` / `data.models` / `result.models` 封装，以及 SSE / NDJSON；超时、HTTP、响应读取中断与格式错误分别提示，慢响应不会被误报为格式错误。
  - 没有 `gateway.json` → 用默认地址 `127.0.0.1:3425`（或 `MAGPIE_ADDR`）。
  - 页面页脚（非运行状态）显示 `magpie <version>`（读自 `gateway.json` 的 `version`，未知时不显示），方便一眼判断版本问题。
- **不支持**：没有页面插件机制的更老 magpie（`< 0.1.1340`）。

## 隐私与安全

- 页面服务只绑定 `127.0.0.1`，不监听局域网或公网；只接受 `Host` 为 `127.0.0.1` / `localhost` 的请求，防止 DNS rebinding。
- 跨域只放行 magpie 沙箱页面的不透明来源（`Origin: null`）与服务自身来源，其他网站来源一律不放行（允许的方法为 `GET` / `POST` / `PUT` / `DELETE` / `OPTIONS`）。
- **页面与本地配置**：`/api/providers` 不返回密钥字段或 `baseAPI`。插件在本机读取 `providers.json`；自动体检和补测会检查 `key` / `keys` 是否有值，并结合协议地址判断能否走网关流式探测。
- **完整备份可能含密钥和账号凭据**。配置目录下的 `provider-health-backups/` 保存启停、移除、清理勾选和更新路由组前的备份；`provider-auto-backups/` 保存自动体检和补测开始时的备份。两处都直接复制 `providers.json`，不脱敏。请像保护原文件一样限制目录访问权限，不要提交到仓库、上传工单或随日志分享。删除检测记录不会删除这些备份。
- 手动检测记录写在 magpie 配置目录下的 `provider-health-history.json`（最多 50 条），只包含检测粒度、单模型超时、指定模型的键、模型来源范围、供应商 id / 名称、状态、测试模型与模型明细（模型名 / 状态 / 命中的协议 / 延迟 / 报错摘要）、逐次尝试轨迹（协议 / 状态 / HTTP 码 / 延迟 / 报错摘要），**不含 API Key，也不含请求 / 响应正文**；文件只留在本机，可在页面里删除单条、勾选批量删除或一键清空。`provider-health-ledger.jsonl` 仅追加探测尝试与运行汇总（含状态、协议、耗时、首字延迟、错误摘要），同样不含密钥与正文。
- 检测设置保存在同目录的 `provider-health-settings.json`，只包含供应商 id、已选模型键（`provider/model`）、模型来源范围、检测粒度与单模型超时，**不含任何密钥**；文件只留在本机。
- 检测进行中会额外写一份 `provider-health-current.json`（同目录，内容与历史记录同类的摘要信息，同样不含密钥与正文），用于宿主重启后把这次检测收尾成「已中断」记录；检测正常结束时会立即删除它，恢复成功或快照损坏时也会被删除，不会长期驻留。
- 页面不使用 `alert` / `confirm` / `prompt`（沙箱 iframe 会拦截），供应商移除使用页内确认框，手动记录删除需要再点一次确认。供应商名称和 ID 通过 `textContent` 渲染。
- 插件不收集遥测数据。检测通过网关或 CLI 向所选供应商发起真实请求，可能消耗额度。分享报错前请检查并遮盖敏感内容。

## 本地接口

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/` | 体检界面 |
| `GET` | `/api/providers` | `{ providers: [{ id, name, off, modelCount, models: [{ id, kind }] }], defaultTimeoutMs, magpieVersion }`，顺序与 `providers.json` 一致，不含任何密钥字段与 `baseAPI`；`models` 是该供应商在网关 `/v1/models` 里的模型（网关顺序，`id` 为完整键 `"provider/model"`，`kind` 为 `chat` / `embedding` / `nontext`），`modelCount` 是其数量；读不到 `/v1/models` 时 `models: []`、`modelCount: null`；`defaultTimeoutMs` 是服务默认的单模型超时，`magpieVersion` 读自 `gateway.json`（未知为 `""`） |
| `GET` | `/api/settings` | `{ settings: { providers, models, modelScope, mode, timeoutMs, updatedAt } }`：上次保存的检测设置（`providers: null` = 全部供应商默认选中；`timeoutMs: null` = 跟随服务默认超时；未保存过时 `updatedAt` 为 `null`） |
| `PUT` | `/api/settings` | 整体替换检测设置，请求体 `{ providers, models, modelScope, mode, timeoutMs }`（缺省字段取默认值）；成功 `200 { saved: true, settings }`，校验失败 `400 bad_request`，请求体超过 64KB `413 payload_too_large`，写盘失败 `500 save_failed` |
| `GET` | `/api/state` | `{ running, startedAt, finishedAt, total, done, gateway, error, selected, mode, modelFilter, providerScope, timeoutMs, magpieVersion, modelTotal, modelDone, results[] }` |
| `POST` | `/api/check` | 启动检测（可选请求体 `{ "providers": ["id", ...], "mode": "selected" \| "representative", "timeoutMs": 30000, "models": ["provider/model", ...], "providerScope": "all" \| "enabled" }`）；正在检测时返回 `409` |
| `POST` | `/api/provider/fallback` | `{ id }`：补测单个启用供应商的全部候选模型。返回 `202` 和 `runId`；不同供应商可并行补测 |
| `GET` | `/api/provider/fallback?providerId=…` | 读取单家候选目录。用 `POST /api/provider/fallback` 提交 `{ id, models }` 精确补测非空清单，刷新后再次核对原始 ID |
| `POST` | `/api/provider/fallback` | `{ runId, action }`，支持 `pause`、`resume`、`cancel`。暂停后在途请求可完成，恢复前不派新模型、不保存；保存阶段不接受控制 |
| `GET` | `/api/provider/fallback` | 指定 `?runId=…` 读取该次补测的进度、汇总和模型明细；不指定则列出进行中与已完成的补测 |
| `POST` | `/api/auto/cancel` | `{ runId }` 仅取消对应补测；空请求或 `{}` 只取消普通自动体检。无效 ID 不会取消其他任务。断线后按原 `runId` 重读进度 |
| `POST` | `/api/provider/disable` | `{ id, off }`：`true` 停用（默认），`false` 启用 |
| `POST` | `/api/provider/remove` | `{ id, confirmed: true }`（缺少明确确认返回 400）：移除普通供应商，插件和账号类供应商只隐藏 |
| `POST` | `/api/models/remove` | `{ confirmed: true, items: [{ providerId, modelId }] }`：仅移除指定供应商的对应勾选，保留候选目录；返回 `removed` 和 `skipped` |
| `GET` | `/api/route-groups?runId=…` | 当前手动轮次的已保存组和推荐 |
| `POST` | `/api/route-groups/preview` | `{ runId, groupId }`：只读差异，有可提交变化时返回 5 分钟一次性票据 |
| `POST` | `/api/route-groups/apply` | `{ runId, groupId, ticket, confirmed: true }`：服务端复核覆盖，核验成功返回 `verified: true` |
| `GET` | `/api/history` | `{ items: [...] }`，含 `source`（`manual` 或 `auto`），新记录在前；加 `?keys=1` 只返回 `{ keys: [...] }` |
| `GET` | `/api/history/:id` | `{ record: {...} }`，手动含 `results`，自动（`auto:<runId>`）含 `counts`、`coverage`、`providers`；不存在返回 `404` |
| `POST` | `/api/history/delete` | 批量删除手动记录，请求体 `{ "ids": ["…"] }`，返回 `{ deleted: N, ids: [...] }` |
| `DELETE` | `/api/history/:id` | 删除手动记录 `{ deleted: true }`；不存在或自动记录返回 `404` |
| `DELETE` | `/api/history` | 仅清空手动记录 `{ cleared: true, removed: N }` |

启停、移除和清理勾选会先把完整的 `providers.json` 复制到 `provider-health-backups/`，备份失败则不写入。手动检测、自动体检或目标供应商的补测正在进行时，管理请求返回 `409 busy`。自动体检和补测另用 `provider-auto-backups/`；备份失败会记录错误，任务仍可能更新勾选。两处备份都可能含密钥，保护方式见[隐私与安全](#隐私与安全)。

`POST /api/check` 的请求体是可选的：

- 不带请求体、`{}`、或 `providers` 为 `null` / 缺省 → 全量检测；
- `{ "providers": ["a", "b"] }` → 只检测这些供应商（去重、按 `providers.json` 顺序，未知 id 忽略）；
- `{ "mode": "selected" }` → **逐个检测所选模型**；`{ "mode": "representative" }` → 每供应商只测 1 个代表模型。**缺省 / `null` 时按 `representative` 处理（与旧版行为一致）**，页面总是显式带上 `mode`（默认 `selected`）；
- `{ "timeoutMs": 60000 }` → 本次运行的单模型单次协议尝试超时（1000–300000 之间的整数）；缺省 / `null` 用服务默认（插件选项 `timeoutMs`，再退到 30000），非法值返回 `400 { error: "bad_request", message: "timeoutMs 需为 1000–300000 之间的整数（毫秒）" }`；
- `{ "models": ["mock-ok/chat-mini", "mock-ok/chat-pro"] }` → 只检测这些模型（完整键，与网关 `/v1/models` 的 id 一致）。缺省 / `null` 表示不按模型过滤；非数组或含非字符串 → `400 bad_request`；空数组 → `400 { error: "empty_selection", message: "请至少选择一个模型" }`。键会去重并与网关最新的 `/v1/models` 求交集（带了 `providers` 且没带 `providerScope` 时只保留这些供应商的模型），顺序按 **`providers.json` 的供应商顺序 + 网关模型顺序**（不是请求数组的顺序）；一个都没命中 → `400 { error: "invalid_selection", message: "所选的模型都不存在或不属于所选供应商" }`。命中后 `selected` 收敛为命中模型所属的供应商、`state.modelFilter` 记下命中的键、有效 `mode` 强制为 `selected`。读不到 `/v1/models` 时仍返回 `202`，错误写进 `state.error`；本次不会重读目录、探测模型或生成历史记录；
- `{ "models": ["p1/m1", "p3/m1"], "providerScope": "all" }` → **模型来源范围**。`providerScope` 只能取 `"all"`（不限供应商）或 `"enabled"`（启用的供应商，即 `providers.json` 里 `off !== true` 的供应商），缺省 / `null` 表示不启用该语义；其他取值（含非字符串）→ `400 { error: "bad_request", message: "providerScope 只能是 all 或 enabled" }`。校验顺序固定为 `mode` → `timeoutMs` → `providerScope` → `providers` → `models`。**只在同时带 `models` 时生效**：`providerScope` 存在时会忽略请求里的 `providers` 子集，允许集合变成全部供应商或未停用的供应商，再与网关 `/v1/models` 求交、去重、按 `providers.json` 顺序 + 网关模型顺序排列；没有命中同样是 `400 invalid_selection`。已停用供应商的模型在 `providerScope: "all"` 下可以被选中，但探测时仍按原规则记为 `skipped`（不发请求）。不按模型过滤时 `providerScope` 被忽略（`state.providerScope` / 记录里为 `null`）；
- 空数组返回 `400 { error: "empty_selection" }`，全部为未知 id 返回 `400 { error: "invalid_selection" }`，非字符串数组、非法 JSON 或非法 `mode` 返回 `400 { error: "bad_request" }`（`mode` 非法时 message 为「mode 只能是 selected 或 representative」），请求体超过 64KB 返回 `413`。

成功启动时返回 `202 { started: true, selected, mode, models, providerScope, timeoutMs }`（`selected` 为 `null` 表示全量；`models` 是本次实际生效的模型过滤键，未指定时为 `null`；`providerScope` 是本次生效的模型来源范围，未按模型过滤时为 `null`；`timeoutMs` 是本次实际使用的超时毫秒数）。

`POST /api/history/delete` 的请求体是 `{ "ids": ["id", ...] }`：

- 合法：过滤出实际存在的 id（字符不合法的 id 直接忽略，不当作错误），一次落盘，返回 `200 { "deleted": N, "ids": [...] }`（`ids` 只含真正被删掉的记录，顺序与历史一致）；一条都没命中时返回 `200 { "deleted": 0, "ids": [] }`（幂等）；
- 非法：非 JSON、非对象、`ids` 不是数组、空数组、数组里含非字符串 → `400 { error: "bad_request", message: "…" }`；请求体超过 64KB → `413 { error: "payload_too_large" }`。

`state.selected` 为 `null` 表示全量检测，否则是选中的供应商 id 数组；子集检测时 `results`、`total`、`done` 只统计选中的供应商（选中的已停用供应商仍以 `skipped` 出现）。`state.mode` 是本次检测的粒度（`selected` / `representative`，尚无检测时为 `null`）；`state.modelFilter` 是本次指定要测的模型键数组（未指定时为 `null`）；`state.providerScope` 是自定义模型检测的模型来源范围（`"all"` / `"enabled"`，未按模型过滤时为 `null`）；`state.timeoutMs` 是本次实际使用的单模型超时毫秒数（尚无检测时为 `null`）；`state.magpieVersion` 是从 `gateway.json` 读到的 magpie 版本号（旧版没有该字段时为 `""`）。`state.total` / `state.done` 数的是供应商，`state.modelTotal` / `state.modelDone` 数的是待探测 / 已探测完的 `(供应商, 模型)` 任务，一个供应商要等它的全部模型测完才计入 `done`（`skipped` / `nomodel` / `nontext` 立即完成）。指定模型检测时，`results` 只包含「至少有 1 个命中模型」的供应商；某个供应商命中的模型全是非文本模型时，它以 `status: "nontext"`、`models: []` 出现在结果里（不发请求）。

`results[]` 每项字段：`{ id, name, status, label, model, protocol, latencyMs, httpStatus, detail, attempts[], at, okModels, totalModels, models[] }`。

- `models[]`：模型明细，每项 `{ model, protocol, status, label, latencyMs, httpStatus, detail, attempts[], at }`（字段与单条结果一致，不含嵌套的 `models`）。只探测到 1 个模型时（快速模式，或该供应商只有 1 个可测模型）供应商行的 `model / protocol / status / label / latencyMs / httpStatus / detail / attempts` 与该模型完全一致，方便老调用方继续用；探测到多个模型时这些字段为空（`model: ""`、`protocol: ""`、`httpStatus: null`、`attempts: []`），`latencyMs` 是可用模型的平均延迟，明细都在 `models[]` 里。
- `okModels` / `totalModels`：该供应商可用模型数与本次探测的模型数（`skipped` / `nomodel` / `nontext` 都是 `0`）。
- `status`：`ok` / `partial`（部分可用）/ 各类异常 / `skipped` / `nomodel` / `nontext` / `interrupted`（已中断）。多模型时全部可用为 `ok`，部分可用为 `partial`，全部不可用取第一个模型的 `status` 与 `label`（被中断的模型也会参与这次汇总）。
- `protocol`：命中的协议 id（`chat` / `responses` / `messages` / `gemini` / `embeddings`）；全部失败时是第一次尝试的协议（通常是 `chat`，配置了 `baseAPI` 时是它对应的协议）；未发请求（`skipped` / `nomodel` / `nontext`）为空字符串。
- `attempts[]`：逐次尝试轨迹，每项 `{ protocol, status, httpStatus, latencyMs, detail }`；未发请求时为空数组。

历史记录字段：`{ id, startedAt, finishedAt, gateway, error, scope: "all" | "selected", selected: string[] | null, mode: "selected" | "representative", timeoutMs: number | null, modelFilter: string[] | null, providerScope: "all" | "enabled" | null, total, summary: { ok, partial, bad, idle }, results[] }`；`GET /api/history` 的摘要不含 `results`、`attempts` 与 `models` 明细（`timeoutMs` / `modelFilter` / `providerScope` 在摘要里保留）。`timeoutMs` 是那次运行实际使用的单模型超时；`modelFilter` 是那次实际检测的模型键（未指定模型时为 `null`）；`providerScope` 是那次自定义模型检测的模型来源范围（`all` = 不限供应商、`enabled` = 启用的供应商；未按模型过滤或旧记录为 `null`）。`summary` 与页面汇总口径一致：`ok` 为可用；`partial` 为部分可用；`bad` 为 `auth / quota / rate / region / risk / model / upstream / bad / timeout / network / empty / interrupted`；`idle` 为 `skipped / nomodel / nontext`。`total` 恒等于 `results.length`。旧版本写下的记录（没有 `mode`、`timeoutMs`、`modelFilter`、`providerScope`、`models[]`、`okModels`、`totalModels`）仍能正常读取：`mode` 补 `representative`，`timeoutMs` / `modelFilter` / `providerScope` 补 `null`，`models` 补 `[]`，`okModels` 按 `status === "ok" ? 1 : 0` 补，`totalModels` 补 `0`，其余字段原样保留。

**检测设置 `provider-health-settings.json`**：与历史文件同目录（`~/.config/magpie/provider-health-settings.json`），格式 `{ version: 1, settings: { providers, models, modelScope, mode, timeoutMs }, updatedAt }`。`PUT /api/settings` 是整体替换：缺省字段取默认值（`providers: null`、`models: []`、`modelScope: "all"`、`mode: "selected"`、`timeoutMs: null`）；`providers` 只能是 `null` 或字符串数组（去重、单条 ≤200 字符、最多 1000 条），`models` 必须是字符串数组（单条 ≤400 字符、最多 2000 条），`modelScope` 只能 `all` / `enabled`，`mode` 只能 `selected` / `representative`，`timeoutMs` 只能 `null` 或 1000–300000 的整数，非法值一律 `400 { error: "bad_request" }`（不静默纠正）。写盘走 `*.tmp` + rename 原子写，写盘失败返回 `500 { error: "save_failed" }` 且内存里的设置保持不变。读取时文件缺失 / 损坏 / 字段非法按默认值逐字段回落。

**进行中快照 `provider-health-current.json`**：与历史文件同目录（`~/.config/magpie/provider-health-current.json`），格式 `{ version: 1, record: { …与历史记录同结构… } }`。检测开始探测前写入一次，之后随模型完成节流更新（最多每 800 毫秒原子写一次，`*.tmp` + rename）；正常结束时先写历史、再删除它。如果检测进行中插件宿主被重启或服务被停止，这份快照会留在磁盘上，下一次启动**在第一次成功绑定端口之后**（端口被占用时待命的新宿主不会抢先收尾）被恢复成一条「已中断」历史记录：快照里仍处于 `pending` 的模型与供应商改成 `interrupted`（`已中断`），多模型供应商重新汇总，`finishedAt` 取恢复时刻，`error` 设为 `检测在完成前被中断（插件宿主重启或服务停止），以下为中断前已得到的结果`，`id` 沿用快照里的 id（因此不会与同一轮检测产生两条记录）；恢复成功后删除快照，损坏 / 结构不对 / 没有任何结果的快照直接删除、不抛错。快照内容与历史记录同类的摘要信息，不含密钥与请求正文。

## 常见问题

<details>
<summary><b>为什么有的供应商显示「超时」？超时怎么调？</b></summary>

单次探测的默认超时是 30 秒（`lib/server.mjs` 里的 `DEFAULT_TIMEOUT_MS`）。中转站排队、模型冷启动或链路本身很慢都可能超过 30 秒。

要调大有两种方式：**页面上**在「检测粒度」那一行的超时下拉里选 10 / 30 / 60 / 90 秒（只对本次检测生效，立即起作用）；**全局默认**用插件选项 `timeoutMs`（1000–300000 毫秒，例如 `magpie plugin options github:napstablook666/magpie-provider-health-plus '{"timeoutMs":60000}'`，重启插件宿主后生效）。页面的下拉默认会选中 `timeoutMs` 的值，如果它不在四个固定档位里，下拉会多出一项「默认（N 秒）」。本次实际使用的超时会写进 `state.timeoutMs` 与历史记录的 `timeoutMs`，记录详情里能看到「超时」一项。

</details>

<details>
<summary><b>我把超时设成 30 秒了，为什么有的供应商还是跑了一分多钟？</b></summary>

因为 `timeoutMs` 是**单个模型单次协议尝试**的超时，不是「一个供应商总共只等这么久」。当某次尝试被判定为「协议 / 模型不匹配」（状态 `model`，或 HTTP 404 / 405 / 501）时，探测会换下一种协议重试——最多 `chat → responses → messages → gemini` 四次，所以最坏情况会叠加成 4 × 超时。逐个检测模式下，一个供应商有多少个模型就是多少条这样的链路（全局并发 32，单个供应商按 AIMD 4→16 限速；流式尝试最多等首输出 8 秒且不超过 `timeoutMs`，JSON / 向量请求仍按 `timeoutMs`）。页面上超时下拉的 `title` 也写了这一点。

</details>

<details>
<summary><b>「自定义模型检测」怎么用？怎么只测某几个模型？</b></summary>

在「检测范围」面板里点开「自定义模型检测（可选）」，先用面板顶部的**模型来源范围**选筛选口径：「**不限供应商**」列出全部供应商在网关里的模型（包括没在供应商 chips 里勾选的，以及已停用的供应商，分组标题会带「已停用」标记）；「**启用的供应商**」只列 `off !== true` 的供应商。然后按供应商分组勾选想测的模型（搜索框可按模型名或供应商名过滤，例如 `gpt-6.1-sol`；「全选可见」一次勾上当前列表里能测的模型，「清空」清空已选）。

勾上任意一个模型后，本次检测就**只测这些模型**：上方的供应商勾选会被忽略（chips 置灰禁用并给出提示）、强制按逐个模型检测（「快速：每供应商 1 个」按钮禁用）、提示行显示「将检测指定的 N 个模型（来自 M 个供应商 · 不限供应商 / 仅启用的供应商）」、右上角按钮变成「检测 N 个模型」。发送时只带 `models` 与 `providerScope`，不带 `providers`。向量模型带「向量」标签，生图 / 语音等非文本模型带「非文本 · 跳过」标签并且不可勾选；已停用供应商的模型即使被选中，探测时也按原规则记为「已停用」不发请求。

</details>

<details>
<summary><b>为什么检测记录里会出现「已中断」？</b></summary>

这表示那一次检测在跑完之前被打断了——最常见的原因是检测进行中 magpie 重启了插件宿主（本地插件文件变动、升级插件、重启 magpie 都会触发宿主重载），或者服务被停止。检测进行中插件会把当前进度写到配置目录的 `provider-health-current.json` 快照里；下一次启动绑定端口成功后，这份快照会被收尾成一条「已中断」记录：已经测完的模型保留原结论，还没测完的模型与供应商标为「已中断」（计入「异常」），记录的 `error` 文案会写明「检测在完成前被中断（插件宿主重启或服务停止），以下为中断前已得到的结果」。想拿到完整结果，重新点一次检测即可。

</details>

<details>
<summary><b>插件宿主重启 / 刷新页面会影响正在进行的检测吗？</b></summary>

- **刷新页面 / 重开插件页**：不影响。检测在本地服务里跑，页面重新打开后只要 `/api/state` 还是 `running: true`，就会继续轮询进度，结束后自动刷新出新的检测记录。
- **magpie 重启插件宿主 / 服务被停止**：正在跑的检测会被打断，但不会凭空消失——下次启动会把它收尾成一条「已中断」记录（见上一条），页面下一次轮询拿到 `running: false` 后会自动刷新「检测记录」把这条记录显示出来。
- **切到「检测记录」标签页等待**：也可以。轮询会一直跑到检测结束，结束后列表与标签页计数自动刷新；如果当时打开着某条旧记录的详情，会自动退回列表。

</details>

<details>
<summary><b>「刷新模型」按钮是干什么的？不点会怎样？</b></summary>

在 Magpie 中变更模型或登录新供应商后，点「刷新模型」就能看到最新列表。不点也可以，启动时会重新读取 `/v1/models`。如果读不到列表，页面会保留指定模型并暂停启动。指定模型检测的后端校验和执行使用同一份列表，不会因为网关短暂故障而改测其他模型。

</details>

<details>
<summary><b>一次检测会消耗多少 token / 费用？</b></summary>

聊天模型用 `max_tokens: 64` 的流式小任务，收到首个输出即停止。逐个检测时，每个可测模型各发起一次探测；快速模式每个启用的供应商最多测一个代表模型。停用、无可用模型或仅有非文本模型的供应商不发请求。启动前可查看检测模式下的预计模型数；协议回退可能增加实际请求次数，费用按供应商计费方式计算。

</details>

<details>
<summary><b>为什么要多协议回退？会不会多花钱？</b></summary>

很多中转站 / 官方端点只实现了部分接口：有的只支持 `/v1/responses`，有的只支持 Anthropic 的 `/v1/messages`，Gemini 原生模型只认 `/v1beta/models/{model}:generateContent`。只用 `/v1/chat/completions` 去测，这些其实能用的供应商会被误判成「模型不可用」。

所以探测会按 `chat → responses → messages → gemini` 依次尝试，**但只在「协议 / 模型不匹配」时才继续**（状态为 `model`，或 HTTP 404 / 405 / 501）。一旦拿到 `ok` 立刻停止；遇到密钥失效、额度不足、限流、地区受限、账号受限、超时、网络错误、上游 5xx、空响应这类供应商级问题也立刻停止——这些跟协议无关，继续换协议只是白花钱，还可能触发风控。所以绝大多数情况下每次检测仍然只花一条最小请求，只有「确实不支持当前协议」的供应商才会多试几次，而每次也都只要 16 个 token。

</details>

<details>
<summary><b>逐个检测和快速模式怎么选？</b></summary>

「逐个检测所选模型」是默认粒度：把每个供应商里你勾选的模型逐个测一遍，好处是能立刻看出「这个中转站是只有便宜的模型能用，还是全部都挂了」，也能发现某个模型被单独下架 / 限流；代价是请求数 ≈ 勾选的模型总数，供应商多、模型多时要跑久一点。想快速摸一遍全局就切到「快速：每供应商 1 个」，每个供应商只挑一个最便宜的代表模型，几十秒扫完。两种粒度随时可以切换，切换不影响已勾选的供应商；检测范围面板的提示行会告诉你这次大概要发多少条请求。

</details>

<details>
<summary><b>为什么只测我在 magpie 里勾选的模型，而不是供应商的全量目录？</b></summary>

网关 `/v1/models` 返回的本来就是「你在供应商里勾选、对 Agent 可见的模型」。没勾选的模型 Agent 根本用不到，测它们既费钱又没意义（还可能因为该模型未开通而误报）。所以插件只在这份列表里工作：勾了什么就测什么，想测更多模型，先在 magpie 里勾上它们。

</details>

<details>
<summary><b>「部分可用」是什么意思？</b></summary>

这是逐个检测模式下才会出现的供应商级汇总状态：该供应商里一部分模型能用、一部分不能用。展开这一行就能看到具体是哪些模型可用、哪些失败、失败原因是什么；详情列会写明 `2 / 3 个模型可用；首个异常：<模型>（<原因>）`。供应商行的延迟是可用模型的平均延迟。所有模型都失败时，供应商行会直接沿用第一个模型的状态（如密钥失效 / 模型不可用 / 上游故障）。

</details>

<details>
<summary><b>结果为什么刷新页面还在，重启 magpie 就没了？</b></summary>

「本次结果」保存在插件宿主进程的内存中，重启 magpie 或重新加载插件后会清空。产出结果的手动检测同时记入 `~/.config/magpie/provider-health-history.json`（最多保留最近 50 条），重启后仍能在「检测记录」回看。仅报错、无结果的手动运行不会记录。自动体检另存，出错也保留。

</details>

<details>
<summary><b>如何只测其中几个供应商？</b></summary>

在「供应商范围」按名称或 ID 搜索并点「仅选匹配」，右上角会显示「检测所选 (N)」。要合并多个搜索结果，先清空，再分别搜索并点「加选匹配」。清除筛选只重置列表，不会清空勾选。指定模型的优先级更高；要按供应商检测，请先清空指定模型。

</details>

<details>
<summary><b>检测记录存在哪里？能删掉吗？怎么批量删除？</b></summary>

手动记录存在 magpie 配置目录的 `provider-health-history.json`（`{ version: 1, records: [...] }`，新记录在前，最多 50 条，超出丢弃最旧的）。自动记录保存在 `provider-auto-state.json` 和对应明细文件中。

「检测记录」中的全选、单条删除、删除所选和「清空手动记录」仅作用于手动快照。删除前需要再次点击确认。自动记录只读，不受清空操作影响。

</details>

<details>
<summary><b>为什么有的供应商显示「仅非文本模型」？</b></summary>

网关 `/v1/models` 里该供应商只有生图、视频、语音（TTS / ASR）、重排这类模型，没有任何聊天模型或向量模型。这类模型测一次可能真的会生成一张图或一段音频，所以插件**不发任何请求**，直接标为「仅非文本模型」，它和「无可用模型」「已停用」一样计入汇总里的「停用」一栏。

</details>

<details>
<summary><b>为什么有的供应商一直显示「无可用模型」？</b></summary>

这说明网关 `/v1/models` 里没有该供应商的模型，常见原因：插件供应商未登录、模型没有在 magpie 中勾选。这类供应商不会发出任何请求。

</details>

<details>
<summary><b>页面一直空白或提示「本地体检服务没有应答」？</b></summary>

确认端口 3498 没有被其他程序占用；被占用时可在插件选项中修改 `port`。若修改过端口，需要重启插件宿主生效。

</details>

<details>
<summary><b>检测设置保存在哪里？刷新页面或重启后会丢吗？</b></summary>

不会丢。页面上的检测范围（供应商勾选、已选模型、模型来源范围、检测粒度、单模型超时）会自动保存到 magpie 配置目录下的 `provider-health-settings.json`（走本地接口 `PUT /api/settings`，防抖 400ms），刷新页面或重启 magpie 后重新打开页面会自动读回（`GET /api/settings`），并在底部设置栏提示「已恢复上次保存的设置（MM-DD HH:MM）」。如果某些已选模型已经不在当前网关列表里、或不属于当前的模型来源范围，恢复时会自动剔除；如果保存的供应商都不存在了，会回落成全选。想清空重来，点设置栏的「恢复默认」即可。注意：模型面板的展开 / 收起、供应商 chips 的展开 / 收起、搜索词与标签页切换不属于检测设置，不会被保存。

</details>

<details>
<summary><b>「已选模型」列表在哪里？怎么移除某个模型？</b></summary>

只要指定了任意模型，「自定义模型检测」区块下方就会出现常驻的「已选模型 N · 来自 M 个供应商」列表，**不需要展开模型面板**就能看到全部已选模型：每枚 chip 显示供应商显示名 + 模型名，右侧的 `×` 可以单独移除该模型，列表右上角的「清空」一次清掉全部。超过 10 个模型时列表默认折叠成约 2 行，用「展开全部 N 个 / 收起」切换；运行中所有移除 / 清空按钮都会被禁用。移除后主按钮、提示行与保存的设置都会同步更新。

</details>

## 开发与测试

插件直接加载仓库中的 `app/style.css` 和 `app/auto.css`。运行插件和执行 `node --test` 都不需要安装 Tailwind。修改样式时，在仓库根目录执行：

```sh
npm ci
# 编辑 ui/ 下的源文件后，重编手动页和自动页
npm run build:css
```

`ui/theme.css` 定义两页共用的主题，`ui/main.css`（引入 `ui/workspace.css`）和 `ui/auto.css` 分别是两个入口。请把源码和两份编译结果一起提交，CI 会用锁定的 Tailwind CSS v4 版本重编并核对差异。

```sh
# 运行全部测试（分类规则、模型选型、模拟网关端到端、CORS/预检、Host 校验、端口待命接管、
#                 自定义选择供应商、检测记录与批量删除、多协议回退、前端静态检查、
#                 超时设置 / 指定模型 / magpie 多版本兼容、中断恢复与模型来源范围）
node --test

# 不经 magpie 独立启动页面服务（开发调试）
node -e "import('./lib/server.mjs').then(m=>m.startService({port:3498,configDir:process.env.USERPROFILE+'/.config/magpie',standalone:true,log:(l,msg)=>console.log(l,msg)}))"
# 浏览器打开 http://127.0.0.1:3498/
```

### 目录结构

```
magpie-provider-health-plus/
├─ package.json           插件清单（magpie.page / magpie.options 等）
├─ index.mjs              插件入口：启动本地页面服务
├─ lib/server.mjs         HTTP 服务、多协议检测引擎、状态分类（无第三方依赖）
├─ lib/route-groups.mjs   本轮路由推荐、差异预览与确认写入
├─ lib/auto-magpie.mjs    供应商目录、CLI 和网关适配
├─ lib/auto-runner.mjs    自动体检、补测与勾选保存
├─ page/                  带路页：index.html、boot.js、icon.svg
├─ app/                   体检界面：index.html、app.js、style.css、auto.html、auto.css、target-picker.js、api-url.cjs、auto-icon.svg
├─ docs/preview.svg       主界面示意图（矢量，纯文本）
├─ docs/history.svg       检测记录示意图（矢量，纯文本）
├─ test/plugin.test.mjs   单元测试与端到端测试
├─ test/features.test.mjs 自定义选择、检测记录与批量删除测试
├─ test/protocols.test.mjs 多协议回退、能力选型与状态分类测试
├─ test/selected-models.test.mjs 逐个检测所选模型、partial 汇总、baseAPI 协议优先与 modelCount 测试
├─ test/options-compat.test.mjs 超时设置、指定模型、刷新模型与 magpie 多版本兼容测试
├─ test/recovery-scope.test.mjs 进行中快照 / 已中断恢复、模型来源范围 providerScope、新布局前端静态与文档一致性测试
├─ test/settings-ui.test.mjs 检测设置持久化（GET / PUT /api/settings）、已选模型列表、筛选与批量管理、断线恢复、范围及历史摘要、文档一致性测试
├─ test/merged-features.test.mjs 本地合并功能回归：脚本 / 内联脚本语法、静态资源、API 签到排除与指定模型匹配测试
├─ .github/workflows/     CI（Node 20 / 22 运行测试）
├─ CHANGELOG.md
├─ LICENSE
└─ README.md / README.en.md
```

### 测试覆盖

共 8 个测试文件、212 个用例，全部通过 `node --test` 运行：

- **单元测试**（`test/plugin.test.mjs`）：HTTP 状态码与报错文案到各状态的映射；模型选型优先级。
- **端到端测试**（`test/plugin.test.mjs`）：本地模拟网关，覆盖全部状态分类与结果顺序。
- **安全与健壮性**（`test/plugin.test.mjs`）：`Origin: null` 的 CORS 放行与 `OPTIONS` 预检、非回环 `Host` 拒绝、端口被占用时的待命与自动接管。
- **多协议与能力选型**（`test/protocols.test.mjs`）：`chat → responses → messages → gemini` 回退链只在「协议 / 模型不匹配」时触发、拿到 `ok` 立即停止、全部失败时取第一次尝试；向量模型只走 `embeddings`；只有非文本模型时不发请求并记为 `nontext`；`region` / `risk` 分类与 429 `Retry-After` 提示；`results[].protocol` / `attempts[]` 的字段与历史落盘。
- **自定义选择供应商**（`test/features.test.mjs`）：`GET /api/providers` 的顺序与字段（`id` / `name` / `off` / `modelCount`，名称回退、不泄露密钥）；子集检测只请求选中的供应商，按 `providers.json` 顺序、去重、忽略未知 id，未选中的不会被请求；子集里选中的已停用 / 无模型供应商仍分别为 `skipped` / `nomodel`；非法请求体（空数组、非数组、非法 JSON、非法 `mode`）返回 `400`、超过 64KB 返回 `413`，且都不会启动检测；无 body / `{}` / `providers: null` 仍按全量检测（默认 `representative`）；运行中再次提交返回 `409`。
- **逐个检测所选模型 / 快速模式**（`test/selected-models.test.mjs`）：`mode: "selected"` 会遍历供应商在 `/v1/models` 里的全部所选模型并逐个探测（非文本模型跳过、向量模型只走 `embeddings`），`mode` 缺省仍按 `representative` 每供应商只测 1 个代表模型；`baseAPI`（`anthropic` 等）把对应协议排到回退链最前面；多模型汇总为 `ok` / `partial` / 全部不可用取第一个模型，单模型供应商行镜像该模型字段；`summary` 为 `{ ok, partial, bad, idle }` 四元组；历史记录里 `models[]` / `okModels` / `totalModels` / `mode` 的落盘与旧记录兼容；`/api/providers` 的 `modelCount`；`state.mode` / `modelTotal` / `modelDone`。
- **检测记录**（`test/features.test.mjs`）：全量与子集各记一条、摘要不含 `results`、详情与本次结果一致；`summary` 口径覆盖全部状态；`POST /api/history/delete` 批量删除（一次落盘、忽略不存在的 id、空 / 非法请求体返回 `400`、幂等）；删除单条与清空（含删除不存在的 id、非法 id 不会误删）同步落盘；重启后记录仍在、删除后重启不复活；50 条上限（新的挤掉最旧的）；坏文件容错（文件缺失 / 非法 JSON / 结构不对 → 空历史，坏记录被丢弃且 `total`、`summary` 重算）；写盘失败时检测仍正常完成、接口不报 500；只有报错没有结果时不记记录。
- **CORS 与前端静态检查**（`test/features.test.mjs`）：`OPTIONS` 预检放行 `DELETE`、`Origin: null` 下 `DELETE /api/history` 返回 `access-control-allow-origin: null`；`app.js` 语法通过、不含 `alert` / `confirm` / `prompt`、不使用 `innerHTML`，引用的元素 id 与 `index.html` 一致；版本号、CHANGELOG、README 接口表与 50 条上限的文档一致性。
- **超时 / 指定模型 / 多版本兼容**（`test/options-compat.test.mjs`）：`parseTimeout` 的取值边界（1000 / 300000 / 非整数 / 越界）与 `POST /api/check` 的 `timeoutMs` 校验、202 回显、`state.timeoutMs`、历史记录的 `timeoutMs`；`models` 的去重、与网关列表求交、按 providers.json + 网关顺序排列、`empty_selection` / `invalid_selection` / `bad_request`、命中后 `selected` 收敛与 `mode` 强制 `selected`、只探测命中模型（非文本跳过、全非文本记 `nontext`）；`/api/providers` 的 `models` / `defaultTimeoutMs` / `magpieVersion`；`providers.json` 对象映射、`baseAPI` 别名、`/v1/models` 格式异常的明确报错；页面上超时下拉、指定模型面板、刷新模型按钮与页脚 magpie 版本的静态检查。
- **中断恢复与模型来源范围**（`test/recovery-scope.test.mjs`）：进行中快照（`provider-health-current.json`，`{ version: 1, record }`）与 `recoverInterrupted` —— 未完成的模型 / 供应商收尾为 `interrupted`（`已中断`）、多模型供应商重算汇总（有 `ok` → `partial`，全非 ok → 取第一个模型）、`skipped` / `ok` / `nomodel` 原样保留、`error` 追加中断说明、`finishedAt` 为恢复时刻、`id` 沿用快照、历史新的在前且受 50 条上限、损坏 / 非对象 / 非法 id / 空 `results` 的快照只删不报错、写历史失败时保留快照；真实服务 + 慢网关的中断恢复（中途停止服务 → 快照保留 → 下次启动收尾成一条 `已中断` 记录，多次重启不重复）、正常完成不留快照、待命实例不抢先收尾；`providerScope` 的 `parseCheckBody` 校验与顺序（`mode → timeoutMs → providerScope → providers → models`）、`all` 忽略 `providers` 子集、`enabled` 只允许未停用供应商、停用供应商的模型命中后仍为 `skipped` 且不发请求、没有 `models` 时不生效、历史摘要 / 详情 / 落盘文件里的 `providerScope` 与旧记录规整；新布局与新控件（`#picker-toggle` / `#pick-note` / `#model-scope-group` / `.picker-block` / `.block-title` / `.mgroup-off` 等）的前端静态检查与文档一致性。
- **保存检测设置与已选模型列表**（`test/settings-ui.test.mjs`）：`normalizeSettings` 的默认值 / 逐字段回落 / 去重 / trim / 截断（200、400）/ 条数上限（1000、2000）/ `timeoutMs` 边界；`parseSettingsBody` 对空体、坏 JSON、数组、null、非法字段一律 `400 bad_request`，缺省字段取默认、未知字段忽略；`createSettingsStore` 的原子写（`*.tmp` + rename、`{ version: 1, settings, updatedAt }`）、写盘失败抛错且内存不变、每实例一份内存；端到端 `GET / PUT /api/settings`（`provider-health-settings.json` 落盘、跨重启持久化、超 64KB `413 payload_too_large`、写盘失败 `500 save_failed`、`OPTIONS` 预检放行 `PUT`、`Origin: null` 放行、多实例隔离、不影响历史 / 状态接口）；`#model-selected` / `#msel-*` 新 DOM、`renderSelectedModels`、`MSEL_COLLAPSE_THRESHOLD = 10`、400ms 防抖自动保存与恢复顺序（`modelScope` → 已选模型 → `knownIds` → 供应商勾选）、`#settings-bar` / `#settings-reset` 的静态与样式检查（主题块外零硬编码色值、720 / 420 媒体查询覆盖新元素）以及文档计数同步与「介绍精简」守卫（`description` / `magpie.summary` / 两份 README 简介的长度与保留事实）。

## 参与贡献

欢迎提交 Issue 和 Pull Request：新的状态分类规则、模型选型策略、界面改进都很有价值。

1. Fork 本仓库并创建分支：`git checkout -b feat/your-feature`
2. 修改代码并补充相应测试
3. 确保 `node --test` 全部通过
4. 提交 Pull Request，并说明改动内容与动机

如果这个插件对你有帮助，欢迎点一个 Star 支持一下。

## 致谢

- [magpie](https://github.com/yetone/magpie) —— 把所有订阅和 API Key 统一成一个模型池的本地网关，本项目赖以存在的基础
- [magpie-community/plugins](https://github.com/magpie-community/plugins) —— magpie 社区插件列表
- [Magpie-Fingerprint-Lab](https://github.com/2010384626/Magpie-Fingerprint-Lab) —— 同为「页面 + 本地服务」架构的插件，本项目的页面服务模式参考了它

## 免责声明

- 本项目是**独立的第三方开源插件**，与 magpie 官方（[yetone/magpie](https://github.com/yetone/magpie)）及任何模型供应商之间**不存在隶属、合作或背书关系**；「magpie」等名称仅用于说明兼容对象，相关商标归其各自所有者所有。
- 检测会经本机 magpie 网关向所选供应商发送最小推理请求（例如 `max_tokens: 64` 的流式小任务），**可能产生少量额度消耗，或触发供应商的计费 / 限流策略**。请在了解自身套餐与计费规则的前提下使用；因检测产生的任何费用由使用者自行承担。
- 检测结果仅反映**检测时刻**的即时可用性，不构成对任何供应商服务质量、稳定性或合规性的保证。因使用本插件产生的任何直接或间接损失，作者不承担责任。
- 历史记录保存在本机配置目录的 `provider-health-history.json` 中，仅包含状态、模型、延迟、协议与报错摘要，**不含密钥**；用户可随时在页面内删除单条、勾选批量删除或一键清空。`provider-health-ledger.jsonl` 同样不含密钥与正文。
- 请遵守所在地区的法律法规及供应商的服务条款。本软件按「现状」提供，不附带任何明示或默示担保，详见 [LICENSE](LICENSE)。

## License

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[MIT](LICENSE) © 2026 Qiqi-Cici
