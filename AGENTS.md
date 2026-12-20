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
