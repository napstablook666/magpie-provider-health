# 维护与验证约定

这些约定来自合并插件和性能优化阶段的返工：语法错误、测试计数与文档不同步、测试模式默认值导致的假失败。每次改动后按下面执行。

## 提交前必跑

```bash
node --test
```

- 改动了 `lib/*.mjs`、`app/*.js` 或 `app/*.html` 内联脚本时，先 `node --check`；`test/merged-features.test.mjs` 也会自动检查所有脚本与内联脚本语法、静态资源引用和白名单。
- 新增或删除用例时，同步更新 `README.md`、`README.en.md`、`CHANGELOG.md` 的用例数，以及 `test/features.test.mjs` 里的 `countText`；`test/recovery-scope.test.mjs`、`test/settings-ui.test.mjs` 会校验数量与文件清单。
- 测试文件仍是 8 个时只改用例数；新增测试文件时还要更新两份 README 与 CHANGELOG 的文件列表及 `files.length` 断言。

## 测试夹具注意

- 手动检测的默认模式是 `representative`，每个供应商只测 1 个代表模型。要验证同一供应商的多个模型（例如限流熔断、逐个检测、计数守恒），在 `postCheck` / `runFullCheck` 中显式传 `mode: "selected"`。
- 模拟网关返回 `application/json` 时，流式探测走 JSON 兼容分支；测试 SSE 必须显式返回 `content-type: text/event-stream`。

## 行为与数据不变量

- 保留 `DEFAULT_TIMEOUT_MS = 30000` 和公开的 5 键 `attempts` 结构（`protocol/status/httpStatus/latencyMs/detail`）；新增的 `transport`、`firstTokenMs` 等观测字段写入账本，不改变旧字段。
- 流式探测以首个正文/推理/工具输出判定成功；首输出超时为 `min(timeoutMs, 8000)`。配额、限流、网络、超时等不确定结果不能被当成模型永久不可用。
- 自动体检任何情况下都不因刷新失败、无匹配、全部失败、取消或不确定错误清空原有 picks；目标模型模式默认只追加通过的模型。
- 计数必须守恒：`ok + failed + unknown + skipped + untested = modelsTotal`；`tested` 只统计真正产生结果的模型。账本 `provider-health-ledger.jsonl` 为只追加观测，写失败不得影响检测结果或收尾。
- 安装目录 `~/.config/magpie/plugins/node_modules/magpie-provider-health` 是本地补丁副本，更新插件会覆盖；改动需同步到仓库并记录到 `~/.config/magpie/plugins/LOCAL-PATCHES.md`。

## 模型列表故障定位

- 先串起实际链路：页面来源与最终 API URL → `/api/providers` 的 `modelCount` / `models` → 网关 `/v1/models`。HTTP 200 不代表模型加载成功：`modelCount: null` 是网关取模失败，`0` 才是已读取且该供应商没有可见模型；补全目录 `/api/model-catalog` 也不等于网关可见列表。
- 网关配置是监听地址，不直接当客户端目的地址；手动与自动体检共用地址解析，显式覆盖保持优先，`[::]`、`0.0.0.0`、`*` 等通配监听值连接回环地址。页面 API 同时覆盖 HTTP(S) 子路径及 `file:` 桥接；失败保留补全目录并显示失败状态，成功空目录才清空。
- 线上验证先记录端口的监听 PID、启动时间、命令行和实际加载目录；磁盘文件变更不代表进程已重载。替换服务前确认手动与自动任务均空闲，准备宿主重载/恢复入口；关闭只限本次确认的旧实例。出现 EADDRINUSE 或新进程未监听时先核对占用者，不启动第二份服务。测试使用临时配置与随机端口，并在 finally / t.after 关闭。

## 验证与修复交接

- 每轮保留一份验证记录：工作树/提交及未提交差异、Node 版本、命令、结果和剩余缺口。同一候选与相同输入复用已有证据；只有代码、配置或运行进程改变，或发现具体缺口时补跑受影响检查，最终合并候选跑一轮上面的必跑项。
- 跨工作树交接必须给出修复提交、精确文件/差异范围和目标分支上的采用状态；独立分支测试通过不等于已集成或已启用。发布只带本轮确认的主题，按文件内差异剥离无关用户改动；包版本、标签、Actions 构建、Release 页面和附件分别核验，标签推送成功不作为 Release 完成证据。
- 发布前以 GitHub 最新正式 Release 的标签为基线，用 `git merge-base --is-ancestor <标签> HEAD` 检查候选是否继承该版本。若已分叉，先核对双方独有的修复与回归用例，在已发布基线上整合；不能仅凭快照日期或测试总数判断新旧。
