<div align="center">

# Provider Health Plus · magpie-provider-health-plus

**Check provider availability in [magpie](https://github.com/yetone/magpie), schedule checks and automatically select working models**

Sends a tiny request to each enabled provider — by default probing every model you ticked, one by one — so you know **which ones actually work right now**.

[English](README.en.md) · [简体中文](README.md)

[![License](https://img.shields.io/github/license/napstablook666/magpie-provider-health-plus?color=blue)](LICENSE)
![magpie](https://img.shields.io/badge/magpie-%E2%89%A5%200.1.1340-5b8cff)
![node](https://img.shields.io/badge/node-%E2%89%A5%2020-339933?logo=nodedotjs&logoColor=white)
[![test](https://github.com/napstablook666/magpie-provider-health-plus/actions/workflows/test.yml/badge.svg)](https://github.com/napstablook666/magpie-provider-health-plus/actions/workflows/test.yml)
![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)
[![GitHub stars](https://img.shields.io/github/stars/napstablook666/magpie-provider-health-plus?style=social)](https://github.com/napstablook666/magpie-provider-health-plus/stargazers)

[Features](#features) · [Screenshots](#screenshots) · [Install](#requirements--installation) · [Usage](#usage) · [Configuration](#configuration) · [Compatibility](#magpie-version-compatibility) · [FAQ](#faq) · [Contributing](#contributing)

</div>

---

## Overview

**Provider Health Plus** is a magpie sidebar page plugin that checks, in one click, which providers actually work right now.

- **What gets probed**: only the models you ticked in magpie (the ones the agent can see), or hand-picked models.
- **How**: one tiny streaming request (`max_tokens: 64`, 8-second first-output timeout) per model through the local gateway, falling back across Chat / Responses / Messages / Gemini / Embeddings and preferring the protocol implied by the provider's `baseAPI`.
- **How to read it**: results roll up per provider (`partial` when only some models work) and expand down to every model and protocol attempt, with latency and a truncated upstream error.
- **Local dashboard**: listens on `127.0.0.1` only. The provider list omits API keys. You can delete check records at any time.


## Plus features

Provider Health Plus builds on [Qiqi-Cici/magpie-provider-health](https://github.com/Qiqi-Cici/magpie-provider-health) 0.1.2 and adds scheduled checks, automatic model selection and per-provider retries.

- **Auto health tab**: refreshes every provider's model catalogue, checks all or specified models, and automatically ticks the working ones, with scheduling, cancellation, progress and per-model details. The separate `magpie-provider-auto` plugin is no longer needed.
- **Tiny streaming probe**: manual and automatic checks share the same streaming probe ("1+1=? 只回答数字，然后说：叮咚鸡", `max_tokens: 64`, 8-second first-output timeout) for Chat / Responses / Anthropic / Gemini; subscription and plugin accounts fall back to `magpie provider test`.
- **Saving picks**: full automatic runs select passing models by default, with an option to retain previous picks that were skipped or inconclusive. A full provider recheck selects only passing models without changing your auto settings. Full replacements use `magpie provider set <id> models=…`. Targeted runs and custom rechecks use `magpie provider models <id> +modelId` to append new passes to the current selection. Each write allows 180 seconds and is verified on disk. A failed refresh, no passes or stopping before the save leaves picks intact. Cancellation does not roll back earlier batches.
- **Automatic checks · Target models**: search `deepseek-4.1-flash` across case, version `v` and separator differences, including `-500K`, `-1017`, `-fast` and `:free` variants. Search selects nothing. Select a group or all filtered matches, then exclude individual rows. Save exact provider ID and model ID pairs. Immediate and scheduled runs check only pairs still present after refresh, never new variants. Passing models are appended to picks by default.
- **Legacy rules and manual autocomplete**: existing `targetModels` keep their case-insensitive exact or explicit `*` wildcard behavior until you confirm saving a fixed list. Manual checks retain fragment completion (e.g. `6.1` → `gpt-6.1-sol`), keyboard navigation and provider hints.
- **Inline run button**: the manual tab adds “立即检测 · N 个模型” next to the selected-model hint.
- **API check-in excluded**: the sign-in-only `api-checkin` provider is excluded from manual checks, autocomplete and automatic checks.
## Screenshots

<p align="center">
  <img src="docs/preview.svg" alt="Provider Health Plus main view: scope panel, summary cards, fuzzy search and the grouped result table" width="880">
</p>

<p align="center"><sub>Main view — scope panel · granularity and timeout · five clickable summary cards · fuzzy search · results grouped per provider (expandable into model details and per-attempt traces)</sub></p>

<p align="center">
  <img src="docs/history.svg" alt="Check records view: the record list and a single read-only record detail" width="880">
</p>

<p align="center"><sub>Check records — checkboxes and bulk delete · summary badges that jump straight to a filter · read-only detail (metadata, filter, search, model details and attempts)</sub></p>

## Features

### Checking

| Capability | Details |
|---|---|
| Every selected model (default) | Walks every model the gateway `/v1/models` exposes to the agent and probes them one by one; **models you did not tick never appear in that list, so they are never probed** |
| Quick mode | One cheapest representative model per provider (chat first, then embeddings) — a full sweep in seconds |
| Multi-protocol fallback | Walks `chat → responses → messages → gemini`, vector models go to `embeddings` only; the next protocol is tried **only** on a protocol/model mismatch, while key, quota and rate-limit problems stop immediately |
| `baseAPI` comes first | A provider's `baseAPI` (`chat` / `responses` / `anthropic` / `gemini`) is mapped to a protocol and moved to the front of the fallback chain; aliases (`openai` / `openai-compatible` / `claude` / `messages` / `google` / `openai-responses`, …) are normalised first |
| Capability-aware selection | Chat models use the chat chain, vector models only `POST /v1/embeddings`, and image / video / speech models are **skipped without a request** so no generation costs are incurred |
| 17 fine-grained statuses | Usable, partial, key / sign-in invalid, out of quota, rate limited, region blocked, account restricted, model unavailable, upstream error, request rejected, timeout, unreachable, empty response, no models, non-text models only, disabled, interrupted (plus `pending` while probing) |
| Chinese error wording | Besides the OpenAI / Anthropic / Gemini error shapes it understands Chinese relays ("无可用渠道" and friends); a `429` carrying `Retry-After` appends "（建议等待 Ns）" to the detail |
| Concurrency 8 | All `(provider, model)` pairs are flattened into one queue and probed by a worker pool of 8, so one slow provider never stalls the run |
| Interruption recovery | An in-flight snapshot is kept on disk, so a run cut short by a magpie host restart / service stop is finished off as an `interrupted` record on the next start instead of vanishing |

### Scope and options

- **Custom scope**: search providers by name or ID and filter by enabled or selected status. Without filters, use Select all / Enabled only / Clear. With a filter, add or deselect matches, or choose **仅选匹配** to replace the selection. All providers are selected by default. The collapsed list shows the first eight, but search covers all providers.
- **Custom model detection (pick models across providers)**: a collapsible area lists models for the current **model scope**, with a search box, Select all visible, Clear and a selected counter. Tick a few models and only those are probed — provider ticks are ignored and per-model granularity is forced. The scope is either 不限供应商 (every provider's gateway models, including unticked and disabled providers) or 启用的供应商 (only providers with `off !== true`); image / speech models are tagged "非文本 · 跳过" and cannot be ticked, vector models are tagged "向量".
- **Selected-model list**: picked models are no longer hidden inside the collapsible panel — a persistent "已选模型 N · 来自 M 个供应商" block (`#model-selected` / `#msel-list`) sits under the 自定义模型检测 block, one chip per picked model (provider display name + model name + a `×` remove button, `data-key` holding the full `provider/model` key) with per-model removal and a one-click 清空; above 10 models it collapses to about two rows behind a `#msel-toggle` ("展开全部 N 个 / 收起"). It always mirrors the current model scope and prunes stale picks after a scope switch, a model refresh or a settings restore; `#model-toggle` keeps the `已指定 N 个模型` label and gets a highlighted state while models are picked.
- **Saved check settings**: the scope on the page (provider ticks, hand-picked models, model scope, granularity, per-model timeout) is **auto-saved** to `provider-health-settings.json` in magpie's config directory (400 ms debounce, `PUT /api/settings`) and restored on the next page load (or after a magpie restart) with a "已恢复上次保存的设置（MM-DD HH:MM）" note in the bottom settings bar (`#settings-bar` / `#settings-status`), which also shows "正在保存设置…" / "设置已保存（HH:MM:SS）" / "保存设置失败：…". `#settings-reset` ("恢复默认") goes back to all providers, per-model granularity, the service default timeout and no hand-picked models. Collapsed states, panel open state, search queries and tab switches are not settings and are never saved.
- **Refresh models**: re-reads the gateway model list and updates providers, `modelCount`, selectable models and the default timeout (pressing the main button also refreshes silently once first).
- **Configurable per-model timeout**: the dropdown on the granularity row offers 10 / 30 / 60 / 90 seconds, and the `timeoutMs` plugin option sets the global default (1000–300000 ms, default 30000). Note this is the timeout of **one protocol attempt for one model**; protocol fallback can stack it several times.
- **magpie version in the footer**: when no check is running the footer appends `magpie <version>` (read from `gateway.json`, hidden on older builds without that field), so compatibility questions are easy to diagnose.

### Results and records

- **Grouped per provider**: a single-model provider shows the model name and its protocol badge; a multi-model provider shows `N 个模型 · M 可用`, rolls up to Usable, Partial, or the first model's status when everything fails.
- **Bulk management**: select individual rows or all current results to copy IDs, enable, disable or remove providers. Bulk enable/disable requires a second click. Single and bulk removals list names and IDs for confirmation. A new search or filter clears the pending confirmation and deselects hidden rows.
- **Review and clear model picks**: open **复核与清理模型** from the latest manual results or one manual history entry. The review covers that run regardless of list filters. Confirming clears only the selected provider/model pairs from current picks, leaving the catalog and history intact. Uncertain outcomes such as rate limits, quota issues, network errors, timeouts and upstream failures are excluded. Removing a whole provider from the scope picker requires separate confirmation.
- **Update routing group**: check one series across providers, disable or remove unwanted providers, then open **更新路由组** in the current results. Use the recommendation or search by name, ID or alias. Only saved groups are editable, including customized `auto-` groups. Customize a discovered group in Magpie first.

  The preview uses all still-enabled, gateway-visible passes from the latest completed manual run, regardless of selection or filtering. It deduplicates exact provider/model pairs, retains the order of existing matches and appends new ones in run order. Recommendations distinguish versions and tiers such as Flash, Flash Lite and Pro. Choose a group manually when there is no clear match; aliases never replace actual IDs. Review the target, strategy, kept, added, removed and excluded entries. **Every old member outside the eligible set will be removed**, including untested entries, patterns and subgroups. Check the acknowledgment and confirm to replace only the target's `members` in `providers.json`.

  Preview and confirmation both recheck configuration and gateway visibility without probing again. Partial catalogs (such as HTTP 206 or a next-page marker) and stream errors block the update to avoid removing valid members. Empty, unchanged, stale or busy updates do not write. If read-back fails, inspect the file and backup before retrying. History, rechecks, automatic checks and runs before a service restart cannot update groups. No detection triggers an update automatically.

- **Expandable layers**: provider row → model sub-row (model name + protocol badge | status | latency | detail) → that model's attempt panel (index, protocol, HTTP status code, status pill, latency, detail).
- **Clickable summary cards**: the five cards at the top (providers / usable / partial / failing / disabled · no models) double as a status filter — press "Failing" to show only failing rows, press it again (or press "Providers") to go back to all. The numbers always count the whole run.
- **Fuzzy search**: matches the provider name, the provider id and model names; space-separated keywords are AND-ed, matching is case-insensitive, a substring hit wins and otherwise a subsequence match is used (`dsv4` finds `deepseek-v4.1-flash`), and matched characters are highlighted. Search stacks with the status filter.
- **Check records**: manual snapshots (blue pointer) and finished automatic runs (purple clock) share a newest-first list. Both the list and detail view identify the source. The last 50 manual records and 20 automatic runs are retained separately.
- **Interrupted records**: while a check runs it keeps writing a `provider-health-current.json` snapshot; if the plugin host is restarted by magpie or the service is stopped, the next start finishes that snapshot off as an `interrupted` record (unfinished models / providers become "已中断", everything already probed is kept) — a check you started no longer disappears without a trace.
- **Records refresh themselves**: when a manual check finishes while you are on the Check records tab, the list and the tab counter reload with the new record; if you had a record detail open, the view returns to the list so the new record is not hidden behind it.

### Experience and safety

- **Manual checks**: the provider scope, model picker, mode and timeout share one form. Use the sidebar to jump to a setting. The header shows what will run. Light and dark themes follow the host, and narrow screens show results as stacked rows.
- **Recovery**: retry a failed save with **重新保存**. If the local service disconnects, the page retries status reads without resubmitting the check. Save any edits to the automatic check settings before starting a run.
- **Zero third-party runtime dependencies**: only Node built-ins and `fetch` — no `npm install` needed.
- **Local first**: the page service binds to `127.0.0.1`, validates `Host` against DNS rebinding, only allows the sandboxed page's `Origin: null` and the service's own origin cross-origin, and omits key fields from `/api/providers`.
- **Resilient**: bounded concurrency, per-attempt timeout, automatic standby and takeover when the port is busy, no errors on host restarts; the page never uses `alert` / `confirm` / `prompt` and renders everything through `textContent`.

## How it works

```mermaid
flowchart LR
    subgraph win["magpie window"]
        P["Sandboxed iframe<br/>page/index.html + boot.js"]
    end
    subgraph host["Plugin host (Bun process)"]
        S["Local page service<br/>127.0.0.1:3498"]
        E["Check engine<br/>lib/server.mjs"]
        S --- E
    end
    G["magpie gateway<br/>127.0.0.1:3425"]
    V["Provider APIs"]

    P -- "read theme/port, then navigate" --> S
    E -- "GET /v1/models" --> G
    E -- "streaming POST chat / responses / messages / gemini / embeddings<br/>concurrency 32 · provider AIMD 4–16 · first output 8 s · max_tokens 64" --> G
    G --> V
```

1. **Bridge page** — magpie loads `page/index.html` in a sandboxed iframe; `page/boot.js` reads the theme and port, then navigates to the local page service.
2. **Local page service** — runs inside the plugin host, binds to `127.0.0.1:3498` only, and serves the page plus JSON endpoints (`/api/state`, `/api/providers`, `/api/settings`, `/api/check`, `/api/history`, `/api/history/delete`).
3. **Enumerate** — reads provider order, on/off state and `baseAPI` from `providers.json` (only the selected ones when a subset is checked), then fetches the models each provider currently exposes to the agent from the gateway's `/v1/models`. **Models you did not tick never appear in that list, so they are never probed.**
4. **Decide what to probe (two granularities + hand-picked models)**:
   - `mode: "selected"` (**every selected model**, the page default): walks every model `/v1/models` lists for that provider and classifies each one — chat models use the chat protocol chain, vector models (`embed` / `embedding` / `bge` / `m3e` / `gte` / `voyage` / `jina-embed`, matched on token boundaries so names like `deepseek-*` are unaffected) use `embeddings` only, and image / video / speech models are skipped without a request. If nothing is testable the provider becomes `nontext`.
   - `mode: "representative"` (**quick mode**): picks a single cheapest representative model (chat first, then embeddings, otherwise `nontext`).
   - **Hand-picked models** (`models: ["provider/model", ...]`): only those keys are probed, ordered by **`providers.json` provider order + gateway `/v1/models` order** (not request order); when `providerScope` (`"all"` = any provider / `"enabled"` = enabled providers) is given, any `providers` subset is ignored and the allowed set becomes every provider or the providers that are not disabled; on a hit `selected` collapses to the providers owning the hits and `mode` is forced to `selected`. If none of the keys hits, the request returns `400 invalid_selection`.
5. **Probe protocols** — a `baseAPI` of `chat` / `responses` / `anthropic` / `gemini` maps to a protocol (`anthropic` → `messages`) and is moved to the front of the fallback chain, with the rest of `chat → responses → messages → gemini` following in order (deduplicated). Each model walks its own chain: Messages also sends `anthropic-version: 2023-06-01`, vector models only `POST /v1/embeddings`. The **per-model, per-attempt** timeout is the run's `timeoutMs` (request body → plugin option `timeoutMs` → default 30000 ms).
6. **Classification and fallback** — classifies by HTTP status code and error message (compatible with OpenAI `{error:{message}}`, Anthropic `{type:"error",error:{message}}`, Gemini `{error:{code,message,status}}` and plain-text / HTML bodies). The next protocol is tried **only** when the previous attempt was a protocol/model mismatch (`status === "model"`, or HTTP 404 / 405 / 501); an `ok` stops immediately, and `auth / quota / rate / region / risk / timeout / network / upstream / bad / empty` stop immediately too — those are provider-level problems, so switching protocol would only cost money or trigger risk control. When everything fails, the final status, detail, HTTP code and latency come from the **first** attempt, while every attempt is kept in `attempts`.
7. **Roll-up** — every finished model recomputes its provider's roll-up (all usable / partial / all failing); a provider only counts as done (`state.done`) once all of its models finished, while `state.modelTotal` / `state.modelDone` report model-level progress.
8. **Persist records** — when a manual run produces results, it is appended as a snapshot to `provider-health-history.json` in the config directory (atomic write, at most 50 records), including the granularity, the per-model timeout, the hand-picked model keys, the model scope, each provider's model details and attempt trace.
9. **In-flight snapshot and interruption recovery** — a run immediately writes its state atomically to `provider-health-current.json` in the same directory (a `*.tmp` file renamed into place, then throttled to at most one update per 800 ms as models finish). A normal finish writes the history record first and deletes the snapshot; if the host is restarted by magpie or the service is stopped, the snapshot stays on disk and the next start, **after it has bound the port successfully**, turns it into an `interrupted` record (unfinished models / providers become `interrupted`, multi-model providers are rolled up again, `finishedAt` is the recovery time, `error` explains the interruption) and deletes it. A standby instance that could not bind the port yet never finishes off a snapshot the old host may still be writing.
10. **Sandbox compatibility** — the page has an opaque origin (`Origin: null`), so the service explicitly allows it and answers `OPTIONS` preflight requests, letting `fetch` reach the local service.

## Requirements & Installation

**Requirements**

| Component | Version | Notes |
|---|---|---|
| magpie | `>= 0.1.1340` (verified on `0.1.4572`) | The page-plugin contract (`magpie.page`) and the "plugin ships a local page service" mechanism are available from this version on |
| Node.js | `>= 20` | **Development and tests only** — magpie runs plugins on its bundled Bun, and the plugin itself has zero runtime dependencies |

**Installation**

```sh
# Install from GitHub (recommended)
magpie plugin add github:napstablook666/magpie-provider-health-plus

# Update
magpie plugin update

# Remove
magpie plugin rm github:napstablook666/magpie-provider-health-plus
```

You can also clone the repository and install it from a local folder (loaded in place, handy for development):

```sh
git clone https://github.com/napstablook666/magpie-provider-health-plus.git
magpie plugin add ./magpie-provider-health-plus
```

Open the magpie window after installing; a **Provider Health Plus** page appears in the sidebar. Restart magpie once if it does not.

## Usage

### Quick start

1. Open **Provider Health Plus** in the sidebar.
2. Pick providers under **供应商范围**. The first visit selects every provider; later visits restore the saved settings. Search by name or ID and press **仅选匹配** to select just the matches.
3. To test specific models, open **自定义模型检测**. Model picks override provider ticks. Use **清空指定模型，按供应商检测** to switch back.
4. Pick the **granularity**: “逐个检测所选模型” (default) probes each selected model; “快速：每供应商 1 个” probes one representative per provider. Picking specific models forces per-model mode.
5. Choose the timeout per protocol attempt under **超时设置** (10 / 30 / 60 / 90 seconds, default 30 seconds).
6. Press **Check all** in the top-right corner (the button reads **Check selected (N)** when only a subset of providers is selected, or **检测 N 个模型** when models are hand-picked).
7. Wait for the progress bar to finish (per-model mode depends on how many models you selected; quick mode usually takes 20–70 seconds; the progress line reads `检测中 x / N 供应商 · 模型 y / M`). You may switch to the Check records tab meanwhile — the list reloads with the new record once the check finishes.
8. Read the results: five summary cards at the top, one row per provider in the table; the little arrow on the left of a row expands the model details, and the arrow on a model row expands that model's attempt trace.
9. To look back, switch to the **Check records (N)** tab: tick several records and press **Delete selected (N)**, or press **View** to open a snapshot.

### Granularity and the hint line

The segmented control ("检测粒度") has two options:

| Option | Behaviour | When to use it |
|---|---|---|
| **逐个检测所选模型** (default) | One probe per testable model you selected, for every provider | To tell whether a relay only serves the cheap models or is down altogether |
| **快速：每供应商 1 个** | One cheapest representative model per provider | For a fast global sweep |

The `modelCount` on each provider includes all gateway models and is an **upper bound** on the number of testable models. The per-model estimate excludes disabled providers and skips image and speech models (生图 / 语音等非文本模型会自动跳过). Switching granularity preserves provider ticks and is disabled during a check.

### Hand-picked models and refreshing

Expand "自定义模型检测（可选）" in the scope panel:

- the **model scope** segmented control at the top of the panel decides which models are listed: "**不限供应商**" (default) lists every provider's gateway models — including providers not ticked in the chip list and disabled ones (their group header carries an "已停用" tag); "**启用的供应商**" lists only providers with `off !== true`. Switching the scope drops picks that no longer belong to it;
- models are grouped per provider (the group header shows the provider name and `已选 / 总数`); every model is a checkable chip, vector models carry a "向量" tag, image / speech models carry "非文本 · 跳过" and cannot be ticked;
- the toolbar has a search box (model or provider name, case-insensitive substring, e.g. `gpt-6.1-sol`), "全选可见", "清空" and a counter ("已选 N 个模型 · 不限供应商" / "未指定：将检测所选供应商的全部已勾选模型");
- picking any model makes the run **only those models**: the provider ticks are ignored (the chips are muted and disabled and a note reads "已指定 N 个模型，本次只检测这些模型，忽略上方供应商勾选"), per-model granularity is forced (the quick-mode button is disabled), the hint reads "将检测指定的 N 个模型（来自 M 个供应商 · 不限供应商）" or "… · 仅启用的供应商", and the main button becomes "检测 N 个模型"; clearing the picks restores everything;
- the payload carries only `models` and `providerScope` (`"all"` / `"enabled"`) and **no `providers`**; model keys use the `"provider/model"` form (identical to the gateway `/v1/models` ids);
- Select all / Enabled only / Clear on the provider chips only change the provider selection — they no longer clear or prune model picks, the two selections are independent.

**Refresh models** updates the providers, selectable models and default timeout, keeping valid selections. A temporary gateway outage preserves model picks. The page also refreshes before starting a run. If the refresh fails, the selected provider scope changes or a picked model disappears, the check stops before sending probes. Refresh and review the header before trying again.

### Timeout

| Where | Value | Effect |
|---|---|---|
| Timeout dropdown on the page | 10 / 30 / 60 / 90 seconds | Applies immediately, for that check only; preselects the `defaultTimeoutMs` slot |
| Plugin option `timeoutMs` | 1000–300000 ms (default 30000) | Service-wide default, effective after the plugin host restarts |
| `timeoutMs` in `POST /api/check` | same range | Temporary override for one run |

When `timeoutMs` is not one of the four fixed choices, an extra "默认（N 秒）" option is added and selected. The timeout actually used is written to `state.timeoutMs` and the record's `timeoutMs`, and the record detail shows a "超时" entry.

⚠️ This is the timeout of **one protocol attempt for one model**, not the total budget for a provider. When an attempt is judged a protocol/model mismatch, the probe retries with the next protocol — up to four times through `chat → responses → messages → gemini` — so the worst case stacks up to 4 × the timeout.

### Saved settings and the selected-model list

- **Auto-save**: after changing provider ticks, model picks, the model scope, the granularity or the timeout, the page sends `PUT /api/settings` after a 400 ms debounce and the bottom settings bar reports "正在保存设置…", "设置已保存（HH:MM:SS）" or "保存设置失败：…". Controls are disabled while a check runs, so nothing is saved then.
- **Auto-restore**: on the next load the page reads `GET /api/settings` and restores the saved provider ticks (intersected with the current list; falls back to all when the saved set is stale; an explicitly saved empty selection stays empty), hand-picked models (pruned against the current gateway list and model scope), model scope, granularity and per-model timeout. A timeout outside the 10 / 30 / 60 / 90 slots gets an extra "N 秒" option selected. A successful restore shows "已恢复上次保存的设置（MM-DD HH:MM）"; a failed read silently keeps the defaults.
- **Restore defaults**: pressing 恢复默认 in the settings bar returns to all providers, per-model granularity, the service default timeout and no hand-picked models, then saves the defaults immediately (status "已恢复默认设置").
- **Selected-model list**: the persistent "已选模型 N · 来自 M 个供应商" block under 自定义模型检测 is independent of the model panel's open state; each chip shows the provider display name, the model name and a remove button, with a one-click 清空, and more than 10 picks collapse to about two rows behind "展开全部 N 个 / 收起". Remove / clear buttons are disabled while a check is running.

### Reading the results

| Column | Meaning |
|---|---|
| Provider | Display name and magpie's internal provider id |
| Model | Single model: the `provider/model` actually requested, with the protocol that answered (Chat / Responses / Messages / Gemini / Embeddings) as a small badge; multi-model: `N 个模型 · M 可用`, with per-model verdicts inside the expanded model details |
| Status | Status pill (see below); "Partial" when only some models work |
| Latency | Milliseconds from request to response (green < 1.5 s, amber < 5 s, red ≥ 5 s); a multi-model provider shows the average latency of its usable models |
| Detail | Reply snippet, or the upstream error message (truncated to 180 characters); a multi-model provider shows `2 / 3 个模型可用；首个异常：<model>（<reason>）` |

The arrow on the left of every provider row expands the **model details**: one row per model (model name + protocol badge | status pill | latency | detail), and the arrow on a model row expands that model's own "Attempts" panel, where each attempt lists its index, protocol, HTTP status code, status pill, latency and detail. A single successful probe still shows one entry, so you can confirm which protocol answered; models that fell back show exactly where they got stuck. Records written by earlier builds have no model details — expanding them shows the provider-level attempt panel directly.

The provider-level status is a roll-up of its models: with exactly one probed model (quick mode, or a provider with a single testable model) the provider row mirrors that model's status / latency / detail; with several models, all usable is "Usable", all failing takes the **first** model's status, and a mix is "Partial". A multi-model provider reports the average latency of its usable models.

### Statuses

| Status | Meaning | Typical cause | Sends a request? |
|---|---|---|---|
| 🟢 Usable | A valid reply was returned | Any protocol returned 2xx with reply content (in per-model mode: every selected model of that provider is usable) | Yes |
| 🟠 Partial | Only some of the selected models work | Per-model mode with a mix of usable and failing models; the detail reads `2 / 3 个模型可用；首个异常：<model>（<reason>）` | Yes |
| 🔴 Key / sign-in invalid | Authentication rejected | 401 (not an account restriction); 403 that is not a risk / region / quota issue (invalid token, official-client-only relay, expired subscription, …); a 400 or a 2xx body carrying auth wording (invalid api key / unauthorized / authentication / token expired / 密钥无效 / 令牌无效 / 鉴权失败, including Anthropic's `authentication_error` type) | Yes |
| 🔴 Out of quota / balance | No balance or quota left | 402; 429 whose message mentions quota / balance / usage limit | Yes |
| 🟠 Rate limited | Rate limit hit | 429 that is not a quota issue; when the response carries `Retry-After`, the detail gains "（建议等待 Ns）" | Yes |
| 🔴 Region blocked | Your region / country is not served | 403 / 451 whose message mentions region / country / territory / 地区 / 区域 | Yes |
| 🔴 Account restricted | Account suspended, frozen or flagged | 401 / 403 / 400 whose message mentions suspended / banned / deactivated / risk control / 风控 / 封禁 / 违规 | Yes |
| 🔴 Model unavailable | Model or endpoint not supported | 404; 400 pointing at a missing model or no available channel (English or Chinese wording, e.g. "当前分组下对于模型 x 无可用渠道"). Chat protocols are retried on Responses / Messages / Gemini before this verdict | Yes |
| 🔴 Upstream error | Provider or relay returned 5xx | 500 / 502 / 503 | Yes |
| 🟠 Request rejected | Other 4xx | 400 with rejected parameters, etc.; Gemini content blocks (`promptFeedback.blockReason`) land here too | Yes |
| 🔴 Timeout | No response within the selected timeout (default 30 seconds) | Relay queueing or already down; raise the timeout to 60 / 90 s on the page or change the default with `timeoutMs` | Yes |
| 🔴 Unreachable | Network-level failure | DNS failure, connection refused, … | Yes |
| 🟠 Empty response | 2xx but no usable reply | Returned an HTML page instead of an API reply (wrong relay URL or model config) | Yes |
| ⚪ Non-text models only | None of the provider's selected models is a chat or embedding model | Every model name is image / video / tts / asr … with no chat or embedding model | No |
| ⚪ No models | The gateway lists no models for this provider | Plugin not signed in, no models ticked, … | No |
| ⚪ Disabled | Turned off in magpie | `off: true` in `providers.json` | No |
| 🔴 Interrupted | The check was cut short before it finished | The plugin host was restarted by magpie, the service was stopped or the process was killed mid-run; unfinished models / providers are marked "已中断" and everything already probed is kept | Only the part already sent |

Roll-up: **usable** = `ok`; **partial** = `partial`; **failing** = `auth / quota / rate / region / risk / model / upstream / bad / timeout / network / empty / interrupted`; **disabled** = `skipped / nomodel / nontext` (none of these three sends a request).

Falling back is not the same thing as the classification above: besides `model` ("Model unavailable" in the table), **HTTP 405 (method not supported) and 501 (not implemented) also trigger the protocol fallback** — they usually mean the relay simply does not implement that endpoint. Their classification still follows the normal rules: 405 counts as "Request rejected" and 501 as "Upstream error".

### Filtering, search and summary cards

**Clickable summary cards**: the five cards at the top (providers / usable / partial / failing / disabled · no models) double as a single-select status filter — press "Failing" to show only failing providers, press it again (or press "Providers") to go back to all. The numbers always count the whole run, never the filtered subset; while a filter is active the footer shows `已筛选：异常（20 / 49）`.

**Fuzzy search**: both "This run" and a record's detail view have a search box above the table, and typing filters immediately (no Enter needed). Space-separated keywords are AND-ed and matched against the provider name, the provider id and the model names (including the expanded model details); matching is case-insensitive, a substring hit wins and a subsequence match is used as a fallback (`dsv4` finds `deepseek-v4.1-flash`, `g4f` finds `gemini-4-flash`), and the matched characters are highlighted in the accent colour.

Search stacks with the status filter — the filter runs first, then the search — and the footer shows both `已筛选：异常（2 / 6）` and `搜索「claude」（2 / 6）`. If a provider only survived because one of its model names matched, that row auto-expands and lists only the matching models; when the provider name / id matched, all of its models are listed. When nothing matches, the hint adapts to the context (search only: "没有找到匹配「xxx」的供应商"; both: "没有符合当前筛选与搜索「xxx」的供应商") and the reset button becomes "清空搜索" / "清除筛选与搜索", clearing both in one click; `Esc` or the × on the right of the box clears the search and keeps the caret in the box. Searching only filters the current view and never triggers a new check; starting a new check resets the filter and clears the search, while poll refreshes keep both untouched.

### Check records

**This run** shows the latest manual check. **Automatic checks** keeps the settings, controls, live progress and a link to **Check records (N)**. Records appear automatically in descending order of finish time. When only a start time is available, the list labels it as such.

**Automatic records (read-only)**: the service records scheduled and on-demand runs even with the page closed. `last` and `history` in `provider-auto-state.json` are deduplicated by run ID. The latest 20 runs exclude manual follow-up probes. Completion does not mean every model passed. Details distinguish usable, failed, unknown, skipped and untested models, with errors, unmatched IDs and pick changes where recorded. Cancellations, errors, failed refreshes and runs without matches also appear.

`provider-auto-details/<runId>.json` holds per-run details (the latest 20 automatic runs and 10 separate provider rechecks). Only matching run IDs are used, including when falling back to `provider-auto-details.json`. Older records may show partial details, provider totals or just the run summary. Missing data is never inferred from current settings or the ledger.

**Manual records**:
- Each row shows its finish time, scope ("全量检测 · 逐个模型" or "指定 N 个供应商 · 快速", or "指定 N 个模型 · 逐个模型" for a hand-picked model check) and summary badges (usable / partial / failing / disabled).
- When a check finishes while you are on this tab the list and the tab counter reload with the new record; if a record detail was open, the view returns to the list first. A run that was interrupted shows up on the next start as an "已中断" record at the top (`error` explains why, unfinished models / providers are marked "已中断" and counted as failing).
- The list has checkboxes: a select-all box in the header (indeterminate when only some are ticked) and one per row; the toolbar shows "N selected" and **Delete selected (N)** on the left (disabled while nothing is selected) and **Clear manual records** on the right — both deletes need a **second click** to confirm.
- Each row's "usable X / partial Y / failing Z / disabled W" badges are clickable and open the record with that filter already applied.
- Clicking a row (or **View**) opens a read-only detail view with finish time, scope, mode, timeout (e.g. `30 秒`, `—` for old records), gateway and the selected provider ids at the top (plus a "指定模型" entry listing the full keys and a "模型范围" entry — `不限供应商` / `启用的供应商` — when models were hand-picked), an "All / Usable / Partial / Failing / Disabled" filter and the same grouped result table below, and **Delete this record** in the top-right corner.
- Inside the detail view the five summary cards and the segmented filter share one filter state, so clicking either one updates the other; when a filter matches nothing, the page shows "没有符合筛选条件的供应商" together with a "查看全部" button.
- Records are stored in `provider-health-history.json` in magpie's config directory; the last **50** are kept (the oldest is dropped beyond that) and they survive a magpie restart. Records written by earlier builds have no `mode`, `timeoutMs`, `modelFilter`, `providerScope` or model details and still load fine.

## Configuration

| Option | Default | Description |
|---|---|---|
| `port` | `3498` | Port of the local page service (`127.0.0.1` only) |
| `timeoutMs` | `30000` | **Per-model, per-protocol-attempt** timeout in milliseconds, range 1000–300000. The page's timeout dropdown (10 / 30 / 60 / 90 s) preselects it, and any single check can still pick another value on the page; an invalid value is ignored and falls back to 30000 |

Check settings need no manual editing: they are auto-saved to `provider-health-settings.json` (`{ version: 1, settings, updatedAt }`) in magpie's config directory and read back by the page; press 恢复默认 at the bottom of the page to go back to the defaults.

Change it in magpie's plugin settings, or from the CLI:

```sh
# change the page service port
magpie plugin options github:napstablook666/magpie-provider-health-plus '{"port":3499}'

# raise the default per-model timeout to 60 seconds
magpie plugin options github:napstablook666/magpie-provider-health-plus '{"port":3498,"timeoutMs":60000}'
```

Restart the plugin host (or toggle the plugin off and on in magpie) for a new port or `timeoutMs` to take effect; the timeout picked on the page applies immediately, no restart needed.

## magpie version compatibility

- **Minimum version**: magpie `>= 0.1.1340`. The `magpie.page` page-plugin contract and the "plugin ships a local page service" mechanism are available from that version on; older magpie builds have no page-plugin mechanism and cannot run this plugin (`engines.magpie` in `package.json` states this).
- **Verified on**: `0.1.4572`.
- **Dependency surface** (only these three, all local):
  1. **Local page service contract** — `magpie.page` (sandboxed iframe loads `page/index.html`, `boot.js` reads `window.magpie.ready` / `options.get()` and navigates to `127.0.0.1:<port>`), the `server(input, options)` export of `index.mjs`, and the `port` / `timeoutMs` plugin options.
  2. **Gateway `/v1/*`** — `GET /v1/models` (the models visible to the agent) and `POST /v1/chat/completions`, `/v1/responses`, `/v1/messages`, `/v1beta/models/{model}:generateContent`, `/v1/embeddings` (probes). The gateway handles authentication, sign-in state and protocol conversion. Automatic checks and provider rechecks also use the Magpie CLI.
  3. **Config directory files** — `providers.json`, `plugin-providers.json`, `gateway.json` (`addr` and `version`) and the `provider-health-history.json` this plugin writes; the `MAGPIE_ADDR` environment variable overrides the gateway address.
- **Degraded behaviour** (version differences never break the page outright):
  - A provider without `baseAPI` (or with an unknown value) starts from Chat and falls back through `chat → responses → messages → gemini`; `baseAPI` aliases (`openai` / `openai-compatible` / `claude` / `messages` / `google` / `openai-responses`, …) are normalised first.
  - An older gateway missing a protocol endpoint (404 / 405 / 501) falls back to the next protocol instead of being misjudged as down.
  - `providers.json` may be an array, `{ providers: [...] }` or an **object map** (`{ "<id>": { name, off, baseAPI } }`); `plugin-providers.json` likewise. Invalid entries are skipped.
  - `/v1/models` entries missing `modalities` / `pricing` / `reasoning` still work (unknown modality is treated as unknown, never as non-text).
  - A malformed `/v1/models` body (not a recognised list wrapper) fails with `GET /v1/models 返回格式无法识别（可能 magpie 版本不兼容）`: `state.error` shows it, and `/api/providers` degrades to `models: []` / `modelCount: null` instead of silently reporting zero models.
  - `/v1/models` waits up to 30 seconds by default (callers can override it within 1–300 seconds); it accepts standard JSON, common `models` / `data.models` / `result.models` wrappers, SSE and NDJSON. Timeouts, HTTP failures, interrupted reads and malformed shapes keep distinct errors, so a slow response is not misreported as a format issue.
  - No `gateway.json` → the default address `127.0.0.1:3425` (or `MAGPIE_ADDR`) is used.
  - The page footer (when not running) shows `magpie <version>` (read from `gateway.json`'s `version`, hidden when unknown), so version problems are easy to spot.
- **Not supported**: older magpie builds without the page-plugin mechanism (`< 0.1.1340`).

## Privacy & Security

- The page service binds to `127.0.0.1` only and accepts requests whose `Host` is `127.0.0.1` or `localhost` (DNS rebinding protection).
- Cross-origin access is granted only to magpie's sandboxed page (opaque origin `Origin: null`) and the service's own origin; other website origins are rejected (allowed methods: `GET`, `POST`, `PUT`, `DELETE`, `OPTIONS`).
- **Dashboard and local configuration**: `/api/providers` omits key fields and `baseAPI`. The plugin reads `providers.json` locally. For automatic checks and rechecks, it looks for a configured `key` or `keys` and a protocol endpoint to decide whether to stream through the gateway.
- **Full backups may contain API keys and account credentials.** In the config directory, `provider-health-backups/` holds copies made before enabling, disabling or removing providers, clearing model picks or updating routing groups. `provider-auto-backups/` holds copies made when automatic checks and provider rechecks start. Both copy `providers.json` without redaction. Restrict access to both directories as you would the original file. Keep them out of version control, support tickets and shared logs. Deleting check records does not delete these backups.
- Manual check records are written to `provider-health-history.json` in magpie's config directory (at most 50 records). They store only the granularity, the per-model timeout, the hand-picked model keys, the model scope, provider id / name, status, tested model and model details (model name / status / protocol that answered / latency / error summary), and the per-attempt trace (protocol / status / HTTP code / latency / error summary) — **no API keys and no request or response bodies**. The file stays on this machine and can be pruned per record, in bulk, or cleared from the page.
- Check settings live in `provider-health-settings.json` next to the history file and only hold provider ids, hand-picked model keys (`provider/model`), the model scope, the granularity and the per-model timeout — **no API keys**; the file stays on this machine.
- While a check is running an extra `provider-health-current.json` snapshot is written next to it (same kind of summary data, no keys and no bodies) so a host restart can finish the run off as an `interrupted` record; it is deleted as soon as the run finishes normally, and also deleted after a successful recovery or when the snapshot is corrupt, so it never lingers.
- The page never uses `alert` / `confirm` / `prompt` (sandboxed iframes block them). Provider removals use an in-page dialog with names and IDs rendered via `textContent`. Deleting manual records requires a second click.
- The plugin collects no telemetry. Probes send real requests to selected providers through the gateway or CLI and can consume quota. Review error messages for sensitive details before sharing them.

## Local API

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Health page |
| `GET` | `/api/providers` | `{ providers: [{ id, name, off, modelCount, models: [{ id, kind }] }], defaultTimeoutMs, magpieVersion }`, same order as `providers.json`, no secret fields and no `baseAPI`; `models` mirrors the gateway `/v1/models` list for that provider (gateway order, `id` is the full `"provider/model"` key, `kind` is `chat` / `embedding` / `nontext`) and `modelCount` is its length; when `/v1/models` cannot be read, `models: []` and `modelCount: null`; `defaultTimeoutMs` is the service default per-model timeout and `magpieVersion` comes from `gateway.json` (`""` when unknown) |
| `GET` | `/api/settings` | `{ settings: { providers, models, modelScope, mode, timeoutMs, updatedAt } }`: the saved check settings (`providers: null` = every provider selected by default; `timeoutMs: null` = follow the service default; `updatedAt` is `null` when nothing was saved yet) |
| `PUT` | `/api/settings` | Replaces the check settings as a whole with `{ providers, models, modelScope, mode, timeoutMs }` (missing fields take their defaults); `200 { saved: true, settings }` on success, `400 bad_request` on validation failure, `413 payload_too_large` over 64 KB, `500 save_failed` when the disk write fails |
| `GET` | `/api/state` | `{ running, startedAt, finishedAt, total, done, gateway, error, selected, mode, modelFilter, providerScope, timeoutMs, magpieVersion, modelTotal, modelDone, results[] }` |
| `POST` | `/api/check` | Start a check (optional body `{ "providers": ["id", ...], "mode": "selected" \| "representative", "timeoutMs": 30000, "models": ["provider/model", ...], "providerScope": "all" \| "enabled" }`); returns `409` while a check is running |
| `POST` | `/api/provider/fallback` | `{ id }`: recheck all candidate models for one enabled provider. Returns `202` and a `runId`. Different providers can run concurrently. |
| `GET` | `/api/provider/fallback?providerId=…` | List one provider’s candidates. POST `{ id, models }` to `/api/provider/fallback` for a nonempty selection of exact IDs, revalidated after refresh. |
| `POST` | `/api/provider/fallback` | `{ runId, action }`: `pause`, `resume` or `cancel`. In-flight probes can finish while paused, but no more start and picks are not saved until resumed. Controls are unavailable during saving. |
| `GET` | `/api/provider/fallback` | Use `?runId=…` for progress, summary and model details, or omit it to list active and completed rechecks. |
| `POST` | `/api/auto/cancel` | `{ runId }` cancels only that recheck. An empty body or `{}` cancels only the regular automatic run. Invalid IDs do not affect other jobs. After disconnecting, read progress with the same `runId`. |
| `POST` | `/api/provider/disable` | `{ id, off }`: `true` disables the provider (default); `false` enables it. |
| `POST` | `/api/provider/remove` | `{ id, confirmed: true }` (400 without explicit confirmation): remove an ordinary provider or hide a plugin or account provider. |
| `POST` | `/api/models/remove` | `{ confirmed: true, items: [{ providerId, modelId }] }`: remove only the specified picks, keeping the candidate catalog. Returns `removed` and `skipped`. |
| `GET` | `/api/route-groups?runId=…` | Saved groups and recommendation for the current manual run. |
| `POST` | `/api/route-groups/preview` | `{ runId, groupId }`: read-only diff; actionable changes include a single-use ticket valid for five minutes. |
| `POST` | `/api/route-groups/apply` | `{ runId, groupId, ticket, confirmed: true }`: revalidate and replace members; returns `verified: true` after read-back. |
| `GET` | `/api/history` | `{ items: [...] }`, newest first, with `source` (`manual` or `auto`); `?keys=1` returns only `{ keys: [...] }` |
| `GET` | `/api/history/:id` | `{ record: {...} }` with manual `results` or automatic (`auto:<runId>`) `counts`, `coverage` and `providers`; `404` when missing |
| `POST` | `/api/history/delete` | Bulk delete manual records with `{ "ids": ["…"] }`, returns `{ deleted: N, ids: [...] }` |
| `DELETE` | `/api/history/:id` | Delete a manual record, `{ deleted: true }`; `404` for missing or automatic records |
| `DELETE` | `/api/history` | Clear only manual records, `{ cleared: true, removed: N }` |

Before changing a provider’s status or removing a provider or model pick, the service copies the full `providers.json` to `provider-health-backups/`. If the backup fails, the file stays unchanged. These requests return `409 busy` during a manual or automatic check, or while the target provider is being rechecked. Automatic checks and rechecks use `provider-auto-backups/` instead. A backup failure is logged and the run may still update picks. For handling both sets of sensitive files, see [Privacy & Security](#privacy--security).

The `POST /api/check` body is optional:

- no body, `{}`, or `providers` missing / `null` → full check;
- `{ "providers": ["a", "b"] }` → check only those providers (deduplicated, ordered as in `providers.json`, unknown ids ignored);
- `{ "mode": "selected" }` → **probe every selected model**; `{ "mode": "representative" }` → one representative model per provider. **When `mode` is missing / `null` it defaults to `representative`** (the older behaviour); the page always sends `mode` explicitly (default `selected`);
- `{ "timeoutMs": 60000 }` → per-model, per-protocol-attempt timeout for this run (an integer within 1000–300000); missing / `null` uses the service default (the `timeoutMs` plugin option, then 30000); anything else returns `400 { error: "bad_request", message: "timeoutMs 需为 1000–300000 之间的整数（毫秒）" }`;
- `{ "models": ["mock-ok/chat-mini", "mock-ok/chat-pro"] }` → probe only these models (full keys, identical to the gateway `/v1/models` ids). Missing / `null` means no model filter; a non-array or non-string entries → `400 bad_request`; an empty array → `400 { error: "empty_selection", message: "请至少选择一个模型" }`. Keys are deduplicated and intersected with the live `/v1/models` list (restricted to the selected providers when `providers` is given and no `providerScope` is set) and ordered by **`providers.json` provider order + gateway model order**, not request order; no hit at all → `400 { error: "invalid_selection", message: "所选的模型都不存在或不属于所选供应商" }`. On a hit, `selected` collapses to the providers owning the hits, `state.modelFilter` keeps the hit keys and the effective `mode` is forced to `selected`. When `/v1/models` cannot be read the request still returns `202` and sets `state.error` without retrying the catalog, probing models or creating a history record;
- `{ "models": ["p1/m1", "p3/m1"], "providerScope": "all" }` → the **model scope**. `providerScope` accepts only `"all"` (any provider) or `"enabled"` (the providers with `off !== true`); missing / `null` disables the feature; any other value (including non-strings) → `400 { error: "bad_request", message: "providerScope 只能是 all 或 enabled" }`. The validation order is fixed: `mode` → `timeoutMs` → `providerScope` → `providers` → `models`. It **only applies together with `models`**: when present it ignores any `providers` subset in the request, so the allowed set becomes every provider or the enabled ones, then intersected with the live `/v1/models`, de-duplicated and ordered by `providers.json` provider order + gateway model order; no hit is still `400 invalid_selection`. Models of disabled providers can be selected under `providerScope: "all"` but are still reported as `skipped` (no request) when probed. Without a model filter `providerScope` is ignored (`null` in `state.providerScope` / records);
- an empty array returns `400 { error: "empty_selection" }`, only unknown ids return `400 { error: "invalid_selection" }`, a non-string-array, invalid JSON or an unknown `mode` returns `400 { error: "bad_request" }` (for `mode` the message is "mode 只能是 selected 或 representative"), and a body over 64 KB returns `413`.

A successful start returns `202 { started: true, selected, mode, models, providerScope, timeoutMs }` (`selected` is `null` for a full check, `models` is the effective model filter or `null` when none was given, `providerScope` is the effective model scope or `null` without a model filter, `timeoutMs` is the timeout actually used in milliseconds).

The `POST /api/history/delete` body is `{ "ids": ["id", ...] }`:

- valid: only ids that actually exist are removed (ids with illegal characters are ignored rather than rejected), the file is written once, and the response is `200 { "deleted": N, "ids": [...] }` (only the records really removed, in history order); when nothing matches it returns `200 { "deleted": 0, "ids": [] }` (idempotent);
- invalid: non-JSON, non-object, `ids` not an array, an empty array, or any non-string item → `400 { error: "bad_request", message: "…" }`; a body over 64 KB → `413 { error: "payload_too_large" }`.

`state.selected` is `null` for a full check, otherwise the selected provider ids; for a subset, `results`, `total` and `done` only cover the selected providers (a selected but disabled provider still shows up as `skipped`). `state.mode` is the granularity of the run (`selected` / `representative`, `null` before the first check); `state.modelFilter` holds the hand-picked model keys (`null` when none were given); `state.providerScope` is the model scope of a hand-picked model check (`"all"` / `"enabled"`, `null` without a model filter); `state.timeoutMs` is the per-model timeout actually used (`null` before the first check); `state.magpieVersion` is the magpie version read from `gateway.json` (`""` on older versions without the field). `state.total` / `state.done` count providers while `state.modelTotal` / `state.modelDone` count pending / finished `(provider, model)` tasks — a provider only counts as done once all of its models finished (`skipped` / `nomodel` / `nontext` finish immediately). With hand-picked models, `results` only contains providers with at least one hit; a provider whose hits are all non-text models shows up as `status: "nontext"` with `models: []` (no request sent).

Each `results[]` item: `{ id, name, status, label, model, protocol, latencyMs, httpStatus, detail, attempts[], at, okModels, totalModels, models[] }`.

- `models[]`: the model details, each `{ model, protocol, status, label, latencyMs, httpStatus, detail, attempts[], at }` (same fields as a single result, without a nested `models`). With exactly one probed model (quick mode, or a provider with a single testable model) the provider row's `model / protocol / status / label / latencyMs / httpStatus / detail / attempts` mirror that model one-to-one so older consumers keep working; with several models those fields are empty (`model: ""`, `protocol: ""`, `httpStatus: null`, `attempts: []`), `latencyMs` is the average latency of the usable models, and everything else lives in `models[]`.
- `okModels` / `totalModels`: usable models and probed models for that provider (`0` for `skipped` / `nomodel` / `nontext`).
- `status`: `ok` / `partial` / the error statuses / `skipped` / `nomodel` / `nontext` / `interrupted` (the run was cut short). With several models, all usable is `ok`, a mix is `partial`, and all failing takes the first model's `status` and `label` (interrupted models take part in that roll-up too).
- `protocol`: the protocol id that answered (`chat` / `responses` / `messages` / `gemini` / `embeddings`); when everything failed it is the first protocol tried (usually `chat`, or the one implied by `baseAPI`); empty for providers that sent nothing (`skipped` / `nomodel` / `nontext`).
- `attempts[]`: the per-attempt trace, each item `{ protocol, status, httpStatus, latencyMs, detail }`; empty when no request was sent.

A record is `{ id, startedAt, finishedAt, gateway, error, scope: "all" | "selected", selected: string[] | null, mode: "selected" | "representative", timeoutMs: number | null, modelFilter: string[] | null, providerScope: "all" | "enabled" | null, total, summary: { ok, partial, bad, idle }, results[] }`; the `GET /api/history` summaries omit `results`, `attempts` and the `models` details (they do keep `timeoutMs` / `modelFilter` / `providerScope`). `timeoutMs` is the per-model timeout that run used; `modelFilter` is the model keys it actually probed (`null` when no models were hand-picked); `providerScope` is the model scope of that hand-picked model check (`all` = any provider, `enabled` = enabled providers; `null` without a model filter and for old records). `summary` uses the same rules as the page chips: `ok` usable; `partial` partially usable; `bad` = `auth / quota / rate / region / risk / model / upstream / bad / timeout / network / empty / interrupted`; `idle` = `skipped / nomodel / nontext`. `total` is always `results.length`. Records written by older versions (no `mode`, `timeoutMs`, `modelFilter`, `providerScope`, `models[]`, `okModels`, `totalModels`) still load: `mode` becomes `representative`, `timeoutMs` / `modelFilter` / `providerScope` become `null`, `models` becomes `[]`, `okModels` falls back to `status === "ok" ? 1 : 0`, `totalModels` to `0`, and every other field keeps its value.

**Check settings `provider-health-settings.json`**: lives next to the history file (`~/.config/magpie/provider-health-settings.json`) with the shape `{ version: 1, settings: { providers, models, modelScope, mode, timeoutMs }, updatedAt }`. `PUT /api/settings` replaces the whole object and missing fields take their defaults (`providers: null`, `models: []`, `modelScope: "all"`, `mode: "selected"`, `timeoutMs: null`); `providers` must be `null` or a string array (de-duplicated, each ≤200 chars, at most 1000), `models` must be a string array (each ≤400 chars, at most 2000), `modelScope` is `all` / `enabled`, `mode` is `selected` / `representative`, `timeoutMs` is `null` or an integer within 1000–300000 — anything else returns `400 { error: "bad_request" }` instead of being silently corrected. Writes are atomic (`*.tmp` + rename); a failed write returns `500 { error: "save_failed" }` and leaves the in-memory settings untouched. On read, a missing / corrupt file or invalid fields fall back to defaults field by field.

**In-flight snapshot `provider-health-current.json`**: lives next to the history file (`~/.config/magpie/provider-health-current.json`) with the shape `{ version: 1, record: { …same structure as a history record… } }`. It is written once before probing starts and then throttled as models finish (at most one atomic `*.tmp` + rename write per 800 ms); a normal finish writes the history record first and then deletes it. If the plugin host is restarted or the service stopped mid-run the snapshot stays on disk and the next start, **after its first successful port bind** (a standby instance never finishes off a snapshot early), recovers it into an `interrupted` history record: models / providers still `pending` become `interrupted` ("已中断"), multi-model providers are rolled up again, `finishedAt` is the recovery time, `error` is set to `检测在完成前被中断（插件宿主重启或服务停止），以下为中断前已得到的结果`, and the snapshot's `id` is kept (so one run never yields two records). The snapshot is deleted after a successful recovery, and a corrupt / malformed / empty one is deleted without raising. It only holds the same kind of summary data as a history record — no keys, no request bodies.

## FAQ

<details>
<summary><b>Why does a provider show "Timeout"? How do I change the timeout?</b></summary>

The default per-probe timeout is 30 seconds (`DEFAULT_TIMEOUT_MS` in `lib/server.mjs`). Relay queueing, cold starts or a slow route can exceed it.

There are two ways to raise it: **on the page**, pick 10 / 30 / 60 / 90 seconds in the timeout dropdown on the granularity row (applies to that check immediately); **as a global default**, use the `timeoutMs` plugin option (1000–300000 ms, e.g. `magpie plugin options github:napstablook666/magpie-provider-health-plus '{"timeoutMs":60000}'`, effective after the plugin host restarts). The dropdown preselects `timeoutMs`; when that value is not one of the four fixed choices, an extra "默认（N 秒）" option is added and selected. The timeout actually used is written to `state.timeoutMs` and the record's `timeoutMs`, and the record detail shows a "超时" entry.

</details>

<details>
<summary><b>I set the timeout to 30 seconds — why did a provider still take over a minute?</b></summary>

Because `timeoutMs` is the timeout of **one protocol attempt for one model**, not the total budget for a provider. When an attempt is judged a protocol/model mismatch (`status: "model"`, or HTTP 404 / 405 / 501), the probe retries with the next protocol — up to four times through `chat → responses → messages → gemini` — so the worst case stacks up to 4 × the timeout. In per-model mode a provider with N models has N such chains (global concurrency 32, with a per-provider AIMD limit of 4→16; streaming attempts wait at most 8 s for the first output, capped by `timeoutMs`, while JSON / embeddings requests still use `timeoutMs`). The dropdown's `title` says the same thing on the page.

</details>

<details>
<summary><b>How do I use "自定义模型检测"? How do I check only a few models?</b></summary>

Expand "自定义模型检测（可选）" in the scope panel and first pick the **model scope** at the top of the panel: "**不限供应商**" lists every provider's gateway models (including providers not ticked in the chip list and disabled ones, whose group header carries an "已停用" tag); "**启用的供应商**" lists only providers with `off !== true`. Then tick the models you want, grouped per provider — the search box filters by model or provider name (e.g. `gpt-6.1-sol`), "全选可见" ticks every testable model currently listed and "清空" clears the picks.

Once any model is picked the run **only probes those models**: provider ticks are ignored (the chips are muted and disabled with a note), per-model granularity is forced (the quick-mode button is disabled), the hint reads "将检测指定的 N 个模型（来自 M 个供应商 · 不限供应商 / 仅启用的供应商）" and the top-right button becomes "检测 N 个模型". The payload carries `models` and `providerScope` and no `providers`. Vector models carry a "向量" tag, image / speech models carry "非文本 · 跳过" and cannot be ticked; models of disabled providers can be picked under "不限供应商" but are still reported as disabled (no request) when probed.

</details>

<details>
<summary><b>Why does a check record say "已中断"?</b></summary>

It means that run was cut short before it finished — most often because magpie restarted the plugin host while the check was running (local plugin file changes, a plugin upgrade or a magpie restart all reload the host) or because the service was stopped. While a check runs the plugin keeps writing its progress to `provider-health-current.json` in the config directory; on the next start, after binding the port, that snapshot is finished off as an "已中断" record: models already probed keep their verdict, unfinished models and providers become "已中断" (counted as failing), and the record's `error` reads "检测在完成前被中断（插件宿主重启或服务停止），以下为中断前已得到的结果". Just run the check again to get a complete result.

</details>

<details>
<summary><b>Does a plugin host restart or a page reload affect a running check?</b></summary>

- **Reloading the page / reopening the plugin page**: no. The check runs inside the local service; when the page comes back and `/api/state` still reports `running: true` it keeps polling the progress and reloads the new record once the run finishes.
- **magpie restarting the plugin host / the service being stopped**: the running check is interrupted, but it does not vanish — the next start finishes it off as an "已中断" record (see above) and the page, on its next poll seeing `running: false`, reloads **Check records** and shows it.
- **Waiting on the Check records tab**: fine too. Polling keeps running until the check ends, then the list and the tab counter reload; if a record detail was open, the view returns to the list.

</details>

<details>
<summary><b>What does the "刷新模型" button do? What if I never press it?</b></summary>

Press **刷新模型** after changing your models or signing in to a new provider in Magpie. Even if you skip it, the page refreshes before starting a check. An unavailable catalog blocks startup and preserves your picks. The server validates and probes hand-picked models against the same `/v1/models` response so a temporary failure cannot turn a targeted check into a full run.

</details>

<details>
<summary><b>How many tokens / how much does one check cost?</b></summary>

Chat probes stream a small task with `max_tokens: 64` and stop at the first output. Per-model mode probes each testable model. Quick mode probes at most one representative per enabled provider. Disabled providers and providers with no testable models send no requests. Check the model estimate before starting. Protocol fallback may add requests, and prices depend on the provider.

</details>

<details>
<summary><b>Why the multi-protocol fallback? Does it cost more?</b></summary>

Many relays and official endpoints implement only some of the APIs: some speak `/v1/responses` only, some speak Anthropic's `/v1/messages` only, and native Gemini models only accept `/v1beta/models/{model}:generateContent`. Probing with `/v1/chat/completions` alone would wrongly report those working providers as "Model unavailable".

So a probe walks the chain — starting with the protocol implied by the provider's `baseAPI` when it has one, then `chat → responses → messages → gemini` — **but only continues on a protocol/model mismatch** (`status === "model"`, or HTTP 404 / 405 / 501). It stops as soon as it gets an `ok`, and it also stops on invalid key, out of quota, rate limit, region blocked, account restricted, timeout, network error, upstream 5xx and empty responses — none of those depend on the protocol, so retrying elsewhere would only cost money and risk triggering risk control. In practice a probe still costs one minimal request; only models that genuinely do not support the current protocol try a few more, and each of those is 16 tokens.

</details>

<details>
<summary><b>Per-model mode or quick mode?</b></summary>

"逐个检测所选模型" is the default: every model you ticked for a provider gets probed, so you can tell whether a relay only serves the cheap models or is down altogether, and spot a single model that was delisted or rate-limited on its own. The cost is roughly one request per selected model, so a long provider list takes a while. Switch to "快速：每供应商 1 个" when you just want a fast global sweep: one cheapest representative model per provider, done in seconds. Both granularities are one click apart and switching never touches the selected providers; the hint line tells you how many requests the current choice implies.

</details>

<details>
<summary><b>Why only the models I ticked instead of the provider's full catalogue?</b></summary>

The gateway's `/v1/models` already returns exactly what you selected in magpie — the models the agent can actually use. Unticked models are never used by the agent, so probing them would waste money and could even report a false failure for a model you never enabled. The plugin therefore stays inside that list: whatever you tick is what gets tested. Tick more models in magpie if you want them covered.

</details>

<details>
<summary><b>What does "Partial" mean?</b></summary>

It is a provider-level roll-up that only appears in per-model mode: some of the provider's selected models work and some do not. Expand the row to see which models are usable, which failed and why; the detail column reads `2 / 3 个模型可用；首个异常：<model>（<reason>）`, and the row's latency is the average of the usable models. When every model fails, the provider row takes the first model's status (key invalid / model unavailable / upstream error …).

</details>

<details>
<summary><b>Why do results survive a page reload but not a magpie restart?</b></summary>

"This run" lives in the plugin host's memory and is cleared when magpie restarts or the plugin reloads. Manual runs with results are also saved to `~/.config/magpie/provider-health-history.json` (last 50 records) and survive a restart. Automatic runs are stored separately, including errors.

</details>

<details>
<summary><b>How do I check only a few providers?</b></summary>

Search for a name or ID under **供应商范围** and choose **仅选匹配**. To combine searches, clear the selection first and press **加选匹配** after each search. Clearing the filter leaves your selection intact. If you have picked specific models, clear those picks first to check by provider.

</details>

<details>
<summary><b>Where are the records stored, and how do I delete them (including in bulk)?</b></summary>

Manual records live in `provider-health-history.json` in magpie's config directory (`{ version: 1, records: [...] }`, newest first, at most 50). Automatic records use `provider-auto-state.json` and the corresponding detail files.

In **Check records**, single deletion, select-all, **Delete selected** and **Clear manual records** apply only to manual snapshots. Deletions require a second click to confirm. Automatic records are read-only.

</details>

<details>
<summary><b>Why does a provider show "Non-text models only"?</b></summary>

The gateway's `/v1/models` lists only image, video, speech (TTS / ASR) or rerank models for it — no chat model and no embedding model. Probing one of those could really generate an image or an audio clip, so the plugin sends **no request** and reports "Non-text models only" instead; like "No models" and "Disabled" it counts toward the "disabled" bucket of the summary.

</details>

<details>
<summary><b>Why does a provider always show "No models"?</b></summary>

The gateway's `/v1/models` lists no models for it — usually because a plugin provider is not signed in or no models are ticked in magpie. No request is sent for these.

</details>

<details>
<summary><b>The page stays blank or says the local health service is not answering.</b></summary>

Make sure port 3498 is not taken by another program; if it is, change `port` in the plugin options and restart the plugin host.

</details>

<details>
<summary><b>Where are the check settings stored? Do they survive a page reload or a restart?</b></summary>

They do. The scope on the page (provider ticks, hand-picked models, model scope, granularity, per-model timeout) is auto-saved to `provider-health-settings.json` in magpie's config directory (`PUT /api/settings`, 400 ms debounce) and read back (`GET /api/settings`) when the page opens again after a reload or a magpie restart, with a "已恢复上次保存的设置（MM-DD HH:MM）" note in the bottom settings bar. Picks that no longer exist in the gateway list or no longer belong to the current model scope are pruned on restore; if none of the saved providers exist any more the selection falls back to all. Press 恢复默认 in the settings bar to start over. The model panel's open state, the provider chips' collapsed state, search queries and the active tab are not settings and are never saved.

</details>

<details>
<summary><b>Where is the "selected models" list? How do I remove one model?</b></summary>

As soon as any model is hand-picked, a persistent "已选模型 N · 来自 M 个供应商" list appears under the 自定义模型检测 block — **without expanding the model panel**. Each chip shows the provider display name and the model name; its `×` button removes that single model and 清空 at the right of the header clears all of them. Above 10 models the list collapses to about two rows behind "展开全部 N 个 / 收起", and every remove / clear button is disabled while a check is running. Removing a model updates the main button, the hint line and the saved settings immediately.

</details>

## Development & Testing

The plugin loads the checked-in `app/style.css` and `app/auto.css` directly. Neither the plugin nor `node --test` needs Tailwind. To change styles, run these commands from the repository root:

```sh
npm ci
# Edit the sources under ui/, then rebuild both pages
npm run build:css
```

Both pages share `ui/theme.css`. The entry points are `ui/main.css` (which imports `ui/workspace.css`) and `ui/auto.css`. Commit the sources and both generated files together. CI rebuilds them with the locked version of Tailwind CSS v4 and checks for differences.

```sh
# Run the whole suite (classification, model selection, mock-gateway end-to-end, CORS/preflight,
#                       Host validation, port standby/takeover, custom provider selection, check
#                       records and bulk delete, multi-protocol fallback, front-end static checks,
#                       timeout setting, hand-picked models, magpie version compatibility,
#                       interrupted-check recovery and model scope)
node --test

# Run the page service standalone (for development)
node -e "import('./lib/server.mjs').then(m=>m.startService({port:3498,configDir:process.env.USERPROFILE+'/.config/magpie',standalone:true,log:(l,msg)=>console.log(l,msg)}))"
# Then open http://127.0.0.1:3498/
```

### Layout

```
magpie-provider-health-plus/
├─ package.json           plugin manifest (magpie.page / magpie.options, …)
├─ index.mjs              entry: starts the local page service
├─ lib/server.mjs         HTTP server, multi-protocol check engine, status classification (no deps)
├─ lib/route-groups.mjs   Routing recommendations, member diffs and confirmed replacement
├─ lib/auto-magpie.mjs    provider catalog, CLI and gateway adapters
├─ lib/auto-runner.mjs    automatic checks, provider rechecks and saving picks
├─ page/                  bridge page: index.html, boot.js, icon.svg
├─ app/                   health page: index.html, app.js, style.css, auto.html, auto.css, target-picker.js, api-url.cjs, auto-icon.svg
├─ docs/preview.svg       main view illustration (vector, plain text)
├─ docs/history.svg       check records illustration (vector, plain text)
├─ test/plugin.test.mjs   unit and end-to-end tests
├─ test/features.test.mjs custom selection, check records and bulk delete tests
├─ test/protocols.test.mjs multi-protocol fallback, capability selection and status classification
├─ test/selected-models.test.mjs per-model probing, partial roll-up, baseAPI protocol preference and modelCount tests
├─ test/options-compat.test.mjs timeout setting, hand-picked models, refresh models and magpie version compatibility tests
├─ test/recovery-scope.test.mjs in-flight snapshot / interrupted recovery, model scope (`providerScope`), new-layout front-end static checks and documentation consistency tests
├─ test/settings-ui.test.mjs saved check settings (`GET / PUT /api/settings`), selected-model list, filtered bulk actions, connection recovery, scope and history summaries, and documentation consistency tests
├─ test/merged-features.test.mjs merged-feature regression: script / inline-script syntax, static assets, API check-in exclusion and target-model matching tests
├─ .github/workflows/     CI (Node 20 / 22)
├─ CHANGELOG.md
├─ LICENSE
└─ README.md / README.en.md
```

### Test coverage

Eight test files, 212 cases, all run with `node --test`:

- **Unit tests** (`test/plugin.test.mjs`) — mapping HTTP status codes and error messages to statuses; model selection priority.
- **End-to-end** (`test/plugin.test.mjs`) — local mock gateway covering every status and result ordering.
- **Security and robustness** (`test/plugin.test.mjs`) — CORS and `OPTIONS` preflight for `Origin: null`, rejection of non-loopback `Host`, port-in-use standby and automatic takeover.
- **Multi-protocol and capability selection** (`test/protocols.test.mjs`) — the `chat → responses → messages → gemini` chain only falls back on a protocol/model mismatch, stops at the first `ok` and reports the first attempt when everything fails; vector models go to `embeddings` only; non-text-only providers send nothing and come back as `nontext`; `region` / `risk` classification and the 429 `Retry-After` hint; `results[].protocol` / `attempts[]` fields and their persistence in the history file.
- **Custom provider selection** (`test/features.test.mjs`) — `GET /api/providers` order and fields (`id` / `name` / `off` / `modelCount`, name fallback, no secrets); a subset check only requests the selected providers, ordered as in `providers.json`, deduplicated, unknown ids ignored, unselected providers never probed; a selected but disabled / model-less provider still comes back as `skipped` / `nomodel`; invalid bodies (empty array, non-array, invalid JSON, unknown `mode`) return `400` and a body over 64 KB returns `413`, none of which starts a check; no body / `{}` / `providers: null` still run a full check (default `representative`); a second submission while running returns `409`.
- **Per-model probing and quick mode** (`test/selected-models.test.mjs`) — `mode: "selected"` walks every model `/v1/models` lists for the provider (non-text models skipped, vector models on `embeddings` only) while a missing `mode` still means one representative model per provider; `baseAPI` (`anthropic`, …) moves its protocol to the front of the fallback chain; multi-model roll-up (`ok` / `partial` / first model when all fail) and the single-model mirror on the provider row; the four-tuple `summary`; `models[]` / `okModels` / `totalModels` / `mode` in the history file plus compatibility with old records; `/api/providers`' `modelCount`; `state.mode` / `modelTotal` / `modelDone`.
- **Check records** (`test/features.test.mjs`) — a full run and a subset run each record one entry, summaries omit `results` and details match the run; `summary` covers every status; `POST /api/history/delete` bulk delete (one disk write, unknown ids ignored, empty / malformed bodies return `400`, idempotent); deleting a record and clearing the list (unknown or malformed ids never delete anything) are written back to disk; records survive a restart and deleted records stay gone; the 50-record cap (the newest evicts the oldest); corrupt-file tolerance (missing file / invalid JSON / wrong shape → empty history, bad records dropped with `total` and `summary` recomputed); a failing disk write still lets the check finish and never returns 500; runs that only errored are not recorded.
- **CORS and front-end static checks** (`test/features.test.mjs`) — `OPTIONS` preflight allows `DELETE` and `DELETE /api/history` with `Origin: null` returns `access-control-allow-origin: null`; `app.js` parses, contains no `alert` / `confirm` / `prompt` and no `innerHTML`, and every element id it references exists in `index.html`; version, CHANGELOG, README endpoint table and the 50-record cap stay in sync.
- **Timeout / hand-picked models / multi-version compatibility** (`test/options-compat.test.mjs`) — `parseTimeout` boundaries (1000 / 300000 / non-integers / out of range) and the `POST /api/check` `timeoutMs` validation, `202` echo, `state.timeoutMs` and the record's `timeoutMs`; `models` deduplication, intersection with the gateway list, ordering by providers.json + gateway order, `empty_selection` / `invalid_selection` / `bad_request`, `selected` collapsing and `mode` forced to `selected` on a hit, probing only the hit models (non-text skipped, all-non-text becomes `nontext`); `/api/providers`' `models` / `defaultTimeoutMs` / `magpieVersion`; object-map `providers.json`, `baseAPI` aliases and the explicit error for a malformed `/v1/models`; static checks for the timeout dropdown, the hand-picked model panel, the refresh button and the footer's magpie version.
- **Interrupted recovery and model scope** (`test/recovery-scope.test.mjs`) — the in-flight snapshot (`provider-health-current.json`, `{ version: 1, record }`) and `recoverInterrupted`: unfinished models / providers become `interrupted` (`已中断`), multi-model providers are rolled up again (an `ok` model → `partial`, none ok → the first model's status), `skipped` / `ok` / `nomodel` stay untouched, the interruption note is appended to `error`, `finishedAt` is the recovery time, the snapshot `id` is kept, the recovered record lands first and still respects the 50-record cap, corrupt / non-object / bad-id / empty-`results` snapshots are only deleted, and a failing history write keeps the snapshot; an end-to-end run against a real service plus a slow gateway (stop the service mid-run → the snapshot survives → the next start turns it into one `已中断` record, never duplicated across restarts), a normal finish leaving no snapshot, and a standby instance that must not steal a snapshot; `providerScope` — `parseCheckBody` validation and ordering (`mode → timeoutMs → providerScope → providers → models`), `all` ignoring any `providers` subset, `enabled` allowing only providers with `off !== true`, disabled providers' models still reported as `skipped` (no request) under `all`, the field having no effect without `models`, and `providerScope` in history summaries / details / the file with old records normalised to `null`; front-end static checks for the new layout and controls (`#picker-toggle` / `#pick-note` / `#model-scope-group` / `.picker-block` / `.block-title` / `.mgroup-off`, …) and documentation consistency.
- **Saved check settings and selected-model list** (`test/settings-ui.test.mjs`) — `normalizeSettings` defaults / field-by-field fallback / de-duplication / trim / truncation (200, 400) / item caps (1000, 2000) / `timeoutMs` boundaries; `parseSettingsBody` rejects an empty body, bad JSON, arrays, `null` and every invalid field with `400 bad_request`, while missing fields take their defaults and unknown fields are ignored; `createSettingsStore` atomic writes (`*.tmp` + rename, `{ version: 1, settings, updatedAt }`), a failing write throwing and leaving memory untouched, and one in-memory copy per instance; end-to-end `GET / PUT /api/settings` (`provider-health-settings.json` on disk, persistence across restarts, `413 payload_too_large` over 64 KB, `500 save_failed` when the disk write fails, `OPTIONS` preflight allowing `PUT`, `Origin: null` allowed, multi-instance isolation, history / state endpoints untouched); the `#model-selected` / `#msel-*` DOM, `renderSelectedModels`, `MSEL_COLLAPSE_THRESHOLD = 10`, the 400 ms debounced auto-save and the restore order (`modelScope` → hand-picked models → `knownIds` → provider ticks), static and style checks for `#settings-bar` / `#settings-reset` (no hard-coded colours outside the theme blocks, the new elements covered by the 720 / 420 media queries) and the documentation counts, plus the short-introduction guard (`description` / `magpie.summary` / both README intro sections stay short and keep their key facts).

## Contributing

Issues and pull requests are welcome: new classification rules, model selection strategies and UI improvements are all valuable.

1. Fork the repository and create a branch: `git checkout -b feat/your-feature`
2. Make your change and add or update tests
3. Make sure `node --test` passes
4. Open a pull request describing what changed and why

If this plugin helps you, a star on the repository is appreciated.

## Acknowledgements

- [magpie](https://github.com/yetone/magpie) — the local gateway that pools all your plans and API keys; this project would not exist without it
- [magpie-community/plugins](https://github.com/magpie-community/plugins) — magpie community plugin registry
- [Magpie-Fingerprint-Lab](https://github.com/2010384626/Magpie-Fingerprint-Lab) — another "page + local service" plugin; this project's page-service pattern was inspired by it

## Disclaimer

- This project is an **independent third-party open-source plugin**. It is not affiliated with, endorsed by or partnered with the magpie project ([yetone/magpie](https://github.com/yetone/magpie)) or with any model provider; names such as "magpie" are used only to describe what this plugin is compatible with, and any trademarks remain the property of their respective owners.
- A check sends minimal inference requests (for example a `max_tokens: 64` tiny streaming probe) to the providers you selected through your local magpie gateway, which **may consume a small amount of quota or trigger billing / rate-limit policies**. Use it with a clear understanding of your own plan and billing rules; any cost incurred by running a check is the user's responsibility.
- Results reflect availability **at the moment of the check only** and are not a guarantee of any provider's service quality, stability or compliance. The author accepts no liability for any direct or indirect loss arising from the use of this plugin.
- Check records are stored in `provider-health-history.json` inside your local magpie config directory and contain only statuses, models, latencies, protocols and error summaries — **never API keys**. You can delete a single record, a selected batch or the whole file from the page at any time. `provider-health-ledger.jsonl` likewise contains no keys or bodies.
- Please comply with the laws of your jurisdiction and with each provider's terms of service. The software is provided "as is", without warranty of any kind, express or implied — see [LICENSE](LICENSE).

## License

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[MIT](LICENSE) © 2026 Qiqi-Cici
