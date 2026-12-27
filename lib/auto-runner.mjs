// 自动体检的运行器：刷新目录 → 分批检测全部模型 → 安全地保存有效模型选择。
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_SETTINGS,
  SETTING_LIMITS,
  findMagpieBin,
  readJson,
  writeJsonAtomic,
  readProviderState,
  isExcludedProvider,
  readPluginProviders,
  picksOf,
  candidatesFor,
  fixedCatalog,
  parseTestOutput,
  classifyResult,
  runMagpie,
  stripAnsi,
  targetCandidates,
  streamProbeModel,
  nativeStreamProvider,
} from "./auto-magpie.mjs";

const STATE_FILE = "provider-auto-state.json";
const DETAILS_FILE = "provider-auto-details.json";
const DETAILS_DIR = "provider-auto-details";
const LEDGER_FILE = "provider-health-ledger.jsonl";
const STREAM_FIRST_TOKEN_MS = 8000;
const LOG_FILE = "provider-auto.log";
const BACKUP_DIR = "provider-auto-backups";
const LOCK_FILE = "provider-auto-run.lock";
const MAX_HISTORY = 20;
const MAX_LOG_LINES = 300;

function nowIso() {
  return new Date().toISOString();
}

function hhmmss(ms = Date.now()) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function clampInt(value, fallback, limit) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(limit.max, Math.max(limit.min, Math.round(n)));
}

function parseListValue(value) {
  if (Array.isArray(value)) {
    return [...new Set(value.map((x) => String(x).trim()).filter(Boolean))];
  }
  if (typeof value === "string") {
    return [...new Set(value.split(/[\s,，;；]+/).map((x) => x.trim()).filter(Boolean))];
  }
  return [];
}

function cleanPairs(value) {
  if (value === null) return null;
  const unique = new Map();
  for (const pair of Array.isArray(value) ? value : []) {
    const { providerId, modelId } = pair || {};
    if (typeof providerId !== "string" || !providerId.trim() || typeof modelId !== "string" || !modelId.trim()) continue;
    unique.set(JSON.stringify([providerId, modelId]), { providerId, modelId });
  }
  return [...unique.values()];
}

function fixedTargets(settings) {
  if (settings.mode !== "target" || !settings.targetPairs) return null;
  const byProvider = new Map();
  for (const { providerId, modelId } of settings.targetPairs) {
    if (!byProvider.has(providerId)) byProvider.set(providerId, new Set());
    byProvider.get(providerId).add(modelId);
  }
  return byProvider;
}

function selectTargets(settings, fixed, id, candidates) {
  if (settings.mode !== "target") return candidates;
  if (!fixed) return targetCandidates(candidates, settings.targetModels);
  const ids = fixed.get(id);
  return candidates.filter((modelId) => ids?.has(modelId));
}

function targetLabel(settings) {
  return settings.targetPairs ? `固定 ${settings.targetPairs.length} 项` : settings.targetModels.join(", ") || "未填写";
}

function readDirectory(dir, keyed) {
  const plugins = readPluginProviders(dir, { keyed });
  const { map } = readProviderState(dir, { keyed });
  if (keyed) {
    for (const [id, p] of map) {
      const plugin = plugins.get(id);
      if (typeof id !== "string" || (plugin && isExcludedProvider(plugin))) map.delete(id);
      else if (!p.name && plugin?.name) p.name = plugin.name;
    }
  }
  return { providers: map, plugins };
}

function eligibleProvider(p, settings) {
  return p?.id && !isExcludedProvider(p) && (!p.off || settings.includeOff) && !p.noModels &&
    (!settings.providers.length || settings.providers.includes(p.id));
}

function cleanSettings(raw, base = DEFAULT_SETTINGS) {
  const s = { ...base, ...(raw && typeof raw === "object" ? raw : {}) };
  return {
    auto: s.auto !== false,
    intervalHours: clampInt(s.intervalHours, base.intervalHours, SETTING_LIMITS.intervalHours),
    nextRunAt: Number.isFinite(Number(s.nextRunAt)) && Number(s.nextRunAt) > 0 ? Number(s.nextRunAt) : null,
    includeOff: s.includeOff === true,
    concurrency: clampInt(s.concurrency, base.concurrency, SETTING_LIMITS.concurrency),
    chunkSize: clampInt(s.chunkSize, base.chunkSize, SETTING_LIMITS.chunkSize),
    keepUnknown: s.keepUnknown === true,
    providers: parseListValue(s.providers),
    mode: s.mode === "target" ? "target" : "all",
    targetPairs: cleanPairs(s.targetPairs),
    targetModels: s.targetPairs === null ? parseListValue(s.targetModels) : [],
    targetAddPicks: s.targetAddPicks !== false,
  };
}

function samePicks(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function lastLine(text, max = 220) {
  const lines = stripAnsi(text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const line = lines.length ? lines[lines.length - 1] : "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

function firstError(res) {
  if (res.error?.message) return String(res.error.message);
  if (res.timedOut) return "超时";
  const t = lastLine(res.stderr) || lastLine(res.stdout);
  return t || `退出码 ${res.code}`;
}

async function pool(items, limit, worker, stop) {
  let next = 0;
  const width = Math.max(1, Math.min(limit, items.length || 1));
  const runners = Array.from({ length: width }, async () => {
    while (true) {
      if (stop && stop()) return;
      const i = next++;
      if (i >= items.length) return;
      try {
        await worker(items[i]);
      } catch (error) {
        // 等其他并发任务收尾后再报告异常，避免仍在写入时就归档。
        items[i].workerError = String(error?.message ?? error);
      }
    }
  });
  await Promise.all(runners);
  const failed = items.find((item) => item.workerError);
  if (failed) throw new Error(`${failed.id}：${failed.workerError}`);
}
export function createTaskPool(limit, stop) {
  const width = Math.max(1, Math.round(Number(limit) || 1));
  const queues = new Map();
  let active = 0;
  let scheduled = false;

  const wake = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(pump);
  };
  const pump = () => {
    scheduled = false;
    while (active < width && queues.size) {
      const [key, jobs] = queues.entries().next().value;
      const job = jobs.shift();
      queues.delete(key);
      if (jobs.length) queues.set(key, jobs);
      if (stop && stop()) {
        job.resolve({ skipped: true });
        continue;
      }
      active++;
      Promise.resolve()
        .then(() => (stop && stop() ? { skipped: true } : job.task()))
        .then(job.resolve, job.reject)
        .finally(() => {
          active--;
          wake();
        })
        .catch(() => {});
    }
  };

  return {
    run(task, key = "") {
      if (stop && stop()) return Promise.resolve({ skipped: true });
      return new Promise((resolve, reject) => {
        if (!queues.has(key)) queues.set(key, []);
        queues.get(key).push({ task, resolve, reject });
        // Defer dispatch so providers can enter the same round-robin queue.
        wake();
      });
    },
  };
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

export class Runner {
  constructor({ configDir, options = {}, log = () => {}, nominalPort = null }) {
    this.configDir = configDir;
    this.options = options;
    this.logFn = log;
    this.nominalPort = nominalPort;
    this.stateFile = path.join(configDir, STATE_FILE);
    this.detailsFile = path.join(configDir, DETAILS_FILE);
    this.detailsDir = path.join(configDir, DETAILS_DIR);
    this.logFile = path.join(configDir, LOG_FILE);
    this.backupDir = path.join(configDir, BACKUP_DIR);
    this.lockFile = path.join(configDir, LOCK_FILE);
    this.lockTimer = null;
    this.ownsLock = false;
    this.bin = findMagpieBin();
    this.state = null;
    this.details = { runId: null, providers: {} };
    this.activeChildren = new Set();
    this.activeAborts = new Set();
    this.cancelled = false;
    this.writeLock = Promise.resolve();
    this.persistTimer = null;
    this.persistPending = false;
    this.schedulerTimer = null;
    this.running = false;
    this.isLeader = false;
    this.logLines = [];
    this.lastPersistAt = 0;
    this.mainRunning = false;
    this.activeRuns = new Map(); // runId -> { run, ctx, ephemeral }
    this.runCtx = new WeakMap();
  }
  _syncRunning() {
    this.running = this.mainRunning || this.activeRuns.size > 0;
  }

  _hasActiveFallbacks() {
    for (const it of this.activeRuns.values()) if (it.ephemeral) return true;
    return false;
  }

  _makeCtx(run) {
    const ctx = {
      runId: run.id,
      // 主运行沿用 this.details，补测使用独立详情对象，多个补测之间互不覆盖。
      details: run.ephemeral ? { runId: run.id, providers: {} } : this.details,
      cancelled: false,
      aborts: new Set(),
      children: new Set(),
    };
    this.runCtx.set(run, ctx);
    this.activeRuns.set(run.id, { run, ctx, ephemeral: !!run.ephemeral });
    this._syncRunning();
    return ctx;
  }

  _ctxOf(run) {
    if (!run) return null;
    let ctx = this.runCtx.get(run);
    if (!ctx) {
      // 所有运行都经 _makeCtx 注册；缺失时补建，避免中断。
      ctx = this._makeCtx(run);
    }
    return ctx;
  }

  _removeCtx(run) {
    const ctx = this.runCtx.get(run) || null;
    this.activeRuns.delete(run.id);
    this.runCtx.delete(run);
    this._syncRunning();
    return ctx;
  }

  _isCancelled(run) {
    const ctx = this.runCtx.get(run);
    return !!(ctx ? ctx.cancelled : this.cancelled);
  }

  getActiveFallbackRuns() {
    const list = [];
    for (const it of this.activeRuns.values()) if (it.ephemeral) list.push(it.run);
    return list;
  }

  getActiveFallback(runId) {
    const it = this.activeRuns.get(runId);
    return it && it.ephemeral ? it.run : null;
  }

  log(message) {
    const line = `[${hhmmss()}] ${message}`;
    this.logLines.push(line);
    if (this.logLines.length > MAX_LOG_LINES) this.logLines.splice(0, this.logLines.length - MAX_LOG_LINES);
    try {
      this.logFn("info", message);
    } catch {
      // 忽略
    }
    try {
      fs.appendFileSync(this.logFile, `${line}\n`, "utf8");
      const st = fs.statSync(this.logFile, { throwIfNoEntry: false });
      if (st && st.size > 2 * 1024 * 1024) {
        try {
          fs.renameSync(this.logFile, `${this.logFile}.old`);
        } catch {
          // 忽略
        }
      }
    } catch {
      // 日志文件写不进去不影响运行。
    }
  }

  load(opts = {}) {
    const dry = opts.dry === true;
    const raw = readJson(this.stateFile, {});
    const base = cleanSettings(
      {
        auto: this.options?.auto,
        intervalHours: this.options?.intervalHours,
        concurrency: this.options?.concurrency,
        chunkSize: this.options?.chunkSize,
        mode: this.options?.mode,
        targetModels: this.options?.targetModels,
        targetPairs: this.options?.targetPairs ?? null,
        targetAddPicks: this.options?.targetAddPicks,
      },
      DEFAULT_SETTINGS,
    );
    const settings = cleanSettings(raw.settings, base);
    if (settings.auto && !settings.nextRunAt) settings.nextRunAt = Date.now() + 10 * 60 * 1000;
    if (!settings.auto) settings.nextRunAt = null;
    const state = {
      version: 1,
      settings,
      run: raw.run && raw.run.status === "running" ? raw.run : null,
      last: raw.last && typeof raw.last === "object" ? raw.last : null,
      history: Array.isArray(raw.history) ? raw.history.slice(0, MAX_HISTORY) : [],
      fallbacks: Array.isArray(raw.fallbacks) ? raw.fallbacks.slice(0, 10) : [],
    };
    // 上次进程异常退出留下的运行记录：只有执行进程已经不在了才清掉。
    if (state.run) {
      const alive = isPidAlive(state.run.pid);
      if (!alive) {
        state.run = null;
        if (settings.auto) settings.nextRunAt = Date.now() + 60 * 1000;
        if (!dry) {
          try {
            const lock = readJson(this.lockFile, null);
            if (lock && !isPidAlive(lock.pid)) fs.unlinkSync(this.lockFile);
          } catch {
            // 忽略
          }
        }
      }
    }
    this.state = state;
    const details = readJson(this.detailsFile, null);
    if (details && typeof details === "object" && details.runId) this.details = details;
    if (!dry) this.saveState();
  }

  saveState() {
    try {
      writeJsonAtomic(this.stateFile, this.state);
      this.lastPersistAt = Date.now();
      this.persistPending = false;
    } catch (error) {
      this.logFn("error", `写入状态失败：${error?.message ?? error}`);
    }
  }

  persistSoon(force = false) {
    if (force || Date.now() - this.lastPersistAt > 1500) {
      if (this.persistTimer) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      this.saveState();
      return;
    }
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.saveState();
    }, 1500);
  }

  getState() {
    return this.state;
  }

  // last 在早期版本中可能是唯一的完整摘要。按运行 ID 合并，不用当前设置补旧记录。
  finishedRuns() {
    const state = this.isLeader ? this.state : readJson(this.stateFile, this.state);
    const runs = new Map();
    for (const entry of [state.last, ...(Array.isArray(state.history) ? state.history : [])]) {
      const id = entry?.runId;
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || entry.trigger === "fallback" || entry.ephemeral) continue;
      if (entry.status === "running" || (!entry.finishedAt && !["done", "error", "cancelled", "interrupted"].includes(entry.status))) continue;
      if (!entry.finishedAt && !entry.startedAt) continue;
      runs.set(id, { ...entry, ...runs.get(id) });
    }
    return [...runs.values()].slice(0, MAX_HISTORY);
  }

  // ---- 供应商范围与候选统计 ----

  getTargetCatalog() {
    const { providers, plugins } = readDirectory(this.configDir, true);
    // 返回完整的供应商维度，让尚未保存的停用开关和名单也可即时过滤。
    return [...providers.values()].filter((p) => !isExcludedProvider(p) && !p.noModels).map((p) => ({
      id: p.id, name: p.name || p.id, off: Boolean(p.off),
      models: fixedCatalog(p, plugins.get(p.id), true),
    }));
  }

  buildPlan() {
    const settings = this.state.settings;
    const fixed = fixedTargets(settings);
    const { providers, plugins } = readDirectory(this.configDir, Boolean(fixed));
    const plan = [];
    for (const p of providers.values()) {
      if (!eligibleProvider(p, settings) || (fixed && !fixed.has(p.id))) continue;
      const pe = plugins.get(p.id) || null;
      const candidates = fixed ? fixedCatalog(p, pe, true) : candidatesFor(p, pe);
      // 只有插件目录、没有模型也没有任何接口的供应商（例如仅签到的插件）跳过。
      if (candidates.length === 0 && pe && !p.baseAPI && !p.url && !p.endpoint && !p.anthropic && !p.gemini && !p.responses) {
        continue;
      }
      plan.push({
        id: p.id,
        name: p.name || p.id,
        provider: p,
        pluginEntry: pe,
        pluginCatalog: fixed ? Array.isArray(pe?.models) : Boolean(pe) && candidates.length > 0,
        allModels: candidates.length,
        candidates: selectTargets(settings, fixed, p.id, candidates),
        refresh: pe ? "plugin" : "pending",
      });
    }
    return plan;
  }

  getScope() {
    const plan = this.buildPlan();
    const settings = this.state.settings;
    const { list } = readProviderState(this.configDir, { keyed: settings.mode === "target" && !!settings.targetPairs });
    const targetMode = settings.mode === "target";
    let models = 0;
    let allModels = 0;
    let matchedProviders = 0;
    for (const item of plan) {
      allModels += item.allModels;
      models += item.candidates.length;
      if (item.candidates.length) matchedProviders++;
    }
    const eligible = list.filter((p) => !isExcludedProvider(p));
    const totalOn = eligible.filter((p) => !p.off).length;
    return {
      providers: plan.length,
      models,
      allModels,
      matchedProviders: targetMode ? matchedProviders : plan.length,
      mode: settings.mode,
      targetModels: settings.targetModels,
      targetPairCount: settings.targetPairs?.length ?? null,
      total: eligible.length,
      on: totalOn,
      off: eligible.length - totalOn,
      pluginProviders: plan.filter((x) => x.pluginEntry).length,
      filtered: settings.providers.length > 0,
    };
  }

  // ---- 设置 ----

  updateSettings(patch) {
    if (!patch || typeof patch !== "object") throw new Error("设置格式不对");
    const prev = this.state.settings;
    const merged = cleanSettings({ ...prev, ...patch }, prev);
    const intervalChanged = merged.intervalHours !== prev.intervalHours;
    const autoTurnedOn = merged.auto && !prev.auto;
    if (!merged.auto) {
      merged.nextRunAt = null;
    } else if (autoTurnedOn) {
      merged.nextRunAt = Date.now() + 10 * 60 * 1000;
    } else if (intervalChanged) {
      const base = this.state.last?.finishedAt || Date.now();
      merged.nextRunAt = base + merged.intervalHours * 3600 * 1000;
      if (merged.nextRunAt < Date.now()) merged.nextRunAt = Date.now() + 60 * 1000;
    } else if (!merged.nextRunAt) {
      merged.nextRunAt = Date.now() + 10 * 60 * 1000;
    }
    // 落盘成功后才切换调度与立即运行的生效配置。
    writeJsonAtomic(this.stateFile, { ...this.state, settings: merged });
    this.state.settings = merged;
    this.log(`设置已更新：模式=${merged.mode === "target" ? `指定模型（${targetLabel(merged)}，${merged.targetAddPicks ? "通过后新增勾选" : "只检测不改勾选"}）` : "全量模型"}，自动=${merged.auto ? `每 ${merged.intervalHours} 小时` : "关"}，并发=${merged.concurrency}，批大小=${merged.chunkSize}，保留未判定=${merged.keepUnknown ? "是" : "否"}，含已停用=${merged.includeOff ? "是" : "否"}${merged.providers.length ? `，限定 ${merged.providers.length} 个供应商` : ""}`);
    return merged;
  }

  // ---- CLI 调用 ----

  _cli(args, opts = {}) {
    const children = opts.ctx?.children || this.activeChildren;
    return runMagpie(this.bin, args, {
      timeoutMs: opts.timeoutMs ?? 90000,
      register: (child) => children.add(child),
      unregister: (child) => children.delete(child),
    });
  }

  async _streamChunk(run, item, provider, chunk) {
    const ctx = this._ctxOf(run);
    const results = new Map();
    const started = Date.now();
    let unsupported = false;
    let cursor = 0;
    const workerCount = Math.max(1, Math.min(4, chunk.length));
    const workers = [];
    for (let w = 0; w < workerCount; w++) {
      workers.push(
        (async () => {
          while (!unsupported) {
            if (ctx.cancelled) return;
            const i = cursor++;
            if (i >= chunk.length) return;
            const model = chunk[i];
            const controller = new AbortController();
            ctx.aborts.add(controller);
            let r;
            try {
              r = await streamProbeModel({
                providerId: item.id,
                provider,
                model,
                configDir: this.configDir,
                timeoutMs: STREAM_FIRST_TOKEN_MS,
                signal: controller.signal,
              });
            } catch (error) {
              r = { ok: false, model, protocol: null, ms: 0, status: 0, error: `stream error: ${error?.message ?? error}` };
            } finally {
              ctx.aborts.delete(controller);
            }
            if (r?.fallbackCli) {
              unsupported = true;
              return;
            }
            if (!r || (controller.signal.aborted && !r.ok)) continue;
            r.model = model;
            results.set(model, r);
          }
        })(),
      );
    }
    await Promise.all(workers);
    return { unsupported, results, cancelled: ctx.cancelled, durationMs: Date.now() - started };
  }
  _killActive() {
    for (const it of this.activeRuns.values()) this._killCtx(it.ctx);
    this._killCtx({ aborts: this.activeAborts, children: this.activeChildren });
  }

  _killCtx(ctx) {
    for (const controller of [...ctx.aborts]) {
      try {
        controller.abort();
      } catch {
        // 忽略
      }
    }
    ctx.aborts.clear();
    for (const child of [...ctx.children]) {
      try {
        child._killTree?.();
      } catch {
        // 忽略
      }
    }
  }

  _withWriteLock(fn) {
    const run = this.writeLock.then(fn, fn);
    this.writeLock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async _savePicks(providerId, picks, ctx = null, appendFrom = null) {
    const chunks = [];
    let current = [];
    let len = 0;
    for (const id of appendFrom === null ? [] : picks.slice(appendFrom)) {
      if (current.length && (len + id.length > 16000 || current.length >= 180)) {
        chunks.push(current);
        current = [];
        len = 0;
      }
      current.push(id);
      len += id.length + 1;
    }
    if (current.length) chunks.push(current);

    return this._withWriteLock(async () => {
      try {
        // 完整替换一次提交；自动指定和自定义补测都只追加，不覆盖检测期间的编辑。
        let expected = picks;
        if (appendFrom !== null) {
          const latest = readProviderState(this.configDir, { keyed: true }).map.get(providerId);
          if (!latest) return { ok: false, error: "保存前读不到供应商配置" };
          expected = [...new Set([...picksOf(latest), ...picks.slice(appendFrom)])];
        }
        const commands = appendFrom === null
          ? [["provider", "set", providerId, `models=${picks.join(",")}`]]
          : chunks.map((ids) => ["provider", "models", providerId, ...ids.map((id) => `+${id}`)]);
        let res;
        for (const args of commands) {
          if (ctx?.cancelled) return { ok: false, error: "运行被取消" };
          res = await this._cli(args, { timeoutMs: 180000, ctx });
          if (res.code !== 0) break;
        }
        const check = readProviderState(this.configDir, { keyed: appendFrom !== null }).map.get(providerId);
        if (!check) return { ok: false, error: "保存后读不到供应商配置" };
        // 命令超时或退出非 0 时也核对落盘结果，避免把已保存误报成失败。
        const actual = picksOf(check);
        if (!samePicks(actual, expected)) {
          return { ok: false, error: res && res.code !== 0 ? firstError(res) : `保存后校验不一致（文件里是 ${actual.length} 个，期望 ${expected.length} 个）` };
        }
        return appendFrom === null ? { ok: true, error: "" } : { ok: true, picks: actual };
      } catch (error) {
        return { ok: false, error: String(error?.message ?? error) };
      }
    });
  }

  _acquireRunLock() {
    if (this.ownsLock) return; // 同进程内补测共享同一把运行锁
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fd = fs.openSync(this.lockFile, "wx");
        try {
          fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }), "utf8");
        } finally {
          fs.closeSync(fd);
        }
        this.ownsLock = true;
        this.lockTimer = setInterval(() => {
          try {
            fs.writeFileSync(this.lockFile, JSON.stringify({ pid: process.pid, at: Date.now() }), "utf8");
          } catch {
            // 忽略心跳写入失败
          }
        }, 10000);
        this.lockTimer.unref?.();
        return;
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
        let stale = true;
        try {
          const lock = readJson(this.lockFile, null);
          const st = fs.statSync(this.lockFile);
          if (lock && isPidAlive(lock.pid) && Date.now() - st.mtimeMs < 60000) stale = false;
        } catch {
          stale = true;
        }
        if (!stale) {
          const err = new Error("另一个 Magpie 实例正在执行自动体检");
          err.statusCode = 409;
          throw err;
        }
        try {
          fs.unlinkSync(this.lockFile);
        } catch {
          // 忽略
        }
      }
    }
    const err = new Error("无法获取运行锁");
    err.statusCode = 409;
    throw err;
  }

  _releaseRunLock() {
    if (this.lockTimer) {
      clearInterval(this.lockTimer);
      this.lockTimer = null;
    }
    if (!this.ownsLock) return;
    this.ownsLock = false;
    try {
      const lock = readJson(this.lockFile, null);
      if (!lock || Number(lock.pid) === process.pid) fs.unlinkSync(this.lockFile);
    } catch {
      // 忽略
    }
  }

  // ---- 运行 ----

  startRun(trigger = "manual") {
    if (this.mainRunning || this.state.run || this.activeRuns.size > 0) {
      const err = new Error("已有一次运行在进行中");
      err.statusCode = 409;
      throw err;
    }
    const settings = this.state.settings;
    if (settings.mode === "target" && !(settings.targetPairs ?? settings.targetModels).length) {
      const err = new Error("指定模型模式需要先选择至少一项并保存设置");
      err.statusCode = 400;
      throw err;
    }
    const plan = this.buildPlan();
    if (plan.length === 0) {
      const err = new Error("当前范围内没有可检测的供应商，请检查供应商筛选或包含已停用开关");
      err.statusCode = 400;
      throw err;
    }
    this._acquireRunLock();
    const runId = `${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}-${randomBytes(8).toString("hex")}`;
    let backupFile = "";
    try {
      fs.mkdirSync(this.backupDir, { recursive: true });
      const src = path.join(this.configDir, "providers.json");
      if (fs.existsSync(src)) {
        backupFile = path.join(this.backupDir, `providers-${runId}.json`);
        fs.copyFileSync(src, backupFile);
      }
    } catch (error) {
      this.log(`备份 providers.json 失败：${error?.message ?? error}（继续运行，但不会自动改选择以外的配置）`);
      backupFile = "";
    }

    const totalModels = plan.reduce((n, x) => n + x.candidates.length, 0);
    const providers = {};
    for (const item of plan) {
      providers[item.id] = {
        id: item.id,
        name: item.name,
        matched: this.state.settings.mode !== "target",
        status: "pending",
        phase: "pending",
        modelsTotal: item.candidates.length,
        tested: 0,
        untested: 0,
        ok: 0,
        failed: 0,
        unknown: 0,
        skipped: 0,
        oldPicks: picksOf(item.provider),
        newPicks: picksOf(item.provider),
        changed: false,
        error: "",
        ms: 0,
        startedAt: null,
        finishedAt: null,
      };
    }
    const run = {
      id: runId,
      trigger,
      status: "running",
      phase: "refresh",
      startedAt: Date.now(),
      finishedAt: null,
      heartbeatAt: Date.now(),
      pid: process.pid,
      cancelRequested: false,
      error: "",
      backup: backupFile,
      totalProviders: plan.length,
      mode: this.state.settings.mode,
      targetModels: [...this.state.settings.targetModels],
      targetPairs: settings.mode === "target" ? settings.targetPairs : null,
      matchedProviders: this.state.settings.mode === "target" ? null : plan.length,
      refreshTotal: plan.filter((x) => !x.pluginCatalog).length,
      refreshDone: 0,
      active: {},
      progress: {
        providersDone: 0,
        providersMatched: 0,
        modelsTotal: totalModels,
        modelsTested: 0,
        modelsUntested: 0,
        modelsOk: 0,
        modelsFailed: 0,
        modelsUnknown: 0,
        changed: 0,
      },
      providers,
      logTail: [],
    };
    this.cancelled = false;
    this.details = { runId, providers: {} };
    this._makeCtx(run);
    this.mainRunning = true;
    this.state.run = run;
    this._syncRunning();
    this.saveState();
    this.log(`开始运行（${trigger === "schedule" ? "定时" : "手动"}）：${plan.length} 个供应商${this.state.settings.mode === "target" ? `，指定模型 ${targetLabel(settings)}` : `，约 ${totalModels} 个候选模型`}；已备份 providers.json`);
    this.runPromise = this._execute(run, plan)
      .catch((error) => {
        this.log(`运行出现意外错误：${error?.stack || error?.message || error}`);
        try {
          run.error = String(error?.message ?? error);
        } catch {
          // 忽略
        }
      })
      .finally(() => {
        this.mainRunning = false;
        this._syncRunning();
      });
    return { ok: true, runId };
  }

  // 选模列表与启动校验使用同一份供应商目录，不依赖聚合目录中的显示名称。
  fallbackCatalog(providerId) {
    const id = typeof providerId === "string" ? providerId.trim() : "";
    if (!id) {
      const err = new Error("缺少供应商 id");
      err.statusCode = 400;
      throw err;
    }
    if (isExcludedProvider(id)) {
      const err = new Error("该供应商不参与检测");
      err.statusCode = 400;
      throw err;
    }
    const providerState = readProviderState(this.configDir);
    const provider = providerState.map.get(id);
    if (!provider) {
      const err = new Error("供应商不存在：" + id);
      err.statusCode = 404;
      throw err;
    }
    if (provider.off) {
      const err = new Error("该供应商已停用，请先启用后再补测");
      err.statusCode = 409;
      throw err;
    }
    const pluginEntry = readPluginProviders(this.configDir).get(id) || null;
    const candidates = candidatesFor(provider, pluginEntry);
    const pluginCatalog = Boolean(pluginEntry) && candidates.length > 0;
    if (!candidates.length && pluginEntry && !pluginCatalog) {
      const err = new Error("该供应商没有可检测的模型");
      err.statusCode = 400;
      throw err;
    }
    return { id, provider, pluginEntry, candidates, pluginCatalog };
  }

  startFallback(providerId, opts = {}) {
    const { id, provider, pluginEntry, candidates: catalog, pluginCatalog } = this.fallbackCatalog(providerId);
    if (this.mainRunning || this.state.run) {
      throw Object.assign(new Error("已有一次运行在进行中，请等待当前任务结束"), { statusCode: 409 });
    }
    if (this.getActiveFallbackRuns().some((r) => r.providerId === id)) {
      throw Object.assign(new Error("该供应商正在补测中，请等待当前补测结束"), { statusCode: 409 });
    }
    const custom = opts.models !== undefined;
    const selected = new Set(Array.isArray(opts.models) ? opts.models : []);
    const candidates = custom ? catalog.filter((model) => selected.has(model)) : catalog;
    if (custom && (!selected.size || candidates.length !== selected.size)) {
      throw Object.assign(new Error("请选择该供应商目录中的模型，目录变化后请重新选择"), { statusCode: 400 });
    }

    this._acquireRunLock();
    const runId = `${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}-${randomBytes(8).toString("hex")}`;
    let backupFile = "";
    try {
      fs.mkdirSync(this.backupDir, { recursive: true });
      const src = path.join(this.configDir, "providers.json");
      if (fs.existsSync(src)) {
        backupFile = path.join(this.backupDir, `providers-${runId}.json`);
        fs.copyFileSync(src, backupFile);
      }
    } catch (error) {
      this.log(`备份 providers.json 失败：${error?.message ?? error}（继续运行，但不会自动改选择以外的配置）`);
      backupFile = "";
    }

    const item = {
      id,
      name: provider.name || id,
      provider,
      pluginEntry,
      candidates,
      pluginCatalog,
      refresh: null,
    };
    const totalModels = candidates.length;
    const summary = {
      id,
      name: item.name,
      matched: true,
      status: "pending",
      phase: "pending",
      modelsTotal: totalModels,
      tested: 0,
      untested: totalModels,
      ok: 0,
      failed: 0,
      unknown: 0,
      skipped: 0,
      oldPicks: picksOf(provider),
      newPicks: picksOf(provider),
      changed: false,
      error: "",
      ms: 0,
      startedAt: null,
      finishedAt: null,
    };
    const run = {
      id: runId,
      trigger: "fallback",
      ephemeral: true,
      providerId: id,
      status: "running",
      phase: "refresh",
      startedAt: Date.now(),
      finishedAt: null,
      heartbeatAt: Date.now(),
      pid: process.pid,
      cancelRequested: false,
      error: "",
      backup: backupFile,
      totalProviders: 1,
      paused: false,
      mode: custom ? "target" : "all",
      targetModels: custom ? candidates : [],
      matchedProviders: 1,
      refreshTotal: pluginCatalog ? 0 : 1,
      refreshDone: 0,
      active: {},
      progress: {
        providersDone: 0,
        providersMatched: 0,
        modelsTotal: totalModels,
        modelsTested: 0,
        modelsUntested: 0,
        modelsOk: 0,
        modelsFailed: 0,
        modelsUnknown: 0,
        changed: 0,
      },
      providers: { [id]: summary },
      logTail: [],
    };
    this._makeCtx(run);
    this.saveState();
    this.log(`开始补测 ${item.name} 的${custom ? "所选" : "全部"}模型：约 ${totalModels} 个候选`);
    const fallbackSettings = {
      ...this.state.settings,
      mode: run.mode,
      targetModels: run.targetModels,
      targetPairs: null,
      targetAddPicks: true,
      providers: [id],
      concurrency: 1,
      keepUnknown: false,
    };
    this.runPromise = this._execute(run, [item], fallbackSettings)
      .catch((error) => {
        this.log(`补测出现意外错误：${error?.stack || error?.message || error}`);
        try {
          run.error = String(error?.message ?? error);
        } catch {
          // 忽略
        }
      })
      .finally(() => {
        this._syncRunning();
      });
    return { ok: true, runId, providerId: id, totalModels };
  }

  cancelRun() {
    const run = this.state.run;
    if (!run) return { ok: false, error: "当前没有运行中的任务" };
    const ctx = this._ctxOf(run);
    ctx.cancelled = true;
    this.cancelled = true;
    run.cancelRequested = true;
    this.log("收到取消请求，正在终止进行中的命令…");
    this._killCtx(ctx);
    this.persistSoon(true);
    return { ok: true };
  }

  cancelFallback(runId) {
    return this.controlFallback(runId, "cancel");
  }

  controlFallback(runId, action) {
    const id = String(runId || "");
    const it = this.activeRuns.get(id);
    if (!it || !it.ephemeral) {
      const err = new Error("当前没有运行中的补测任务");
      err.statusCode = 404;
      throw err;
    }
    const { run, ctx } = it;
    if (!["pause", "resume", "cancel"].includes(action)) {
      throw Object.assign(new Error("未知补测操作"), { statusCode: 400 });
    }
    if (run.phase === "save" || ctx.cancelled) {
      throw Object.assign(new Error("补测正在收尾，请稍候"), { statusCode: 409 });
    }
    run.paused = action === "pause";
    if (run.paused) {
      if (!ctx.pauseGate) ctx.pauseGate = new Promise((resolve) => { ctx.wake = resolve; });
    } else {
      ctx.wake?.();
      ctx.pauseGate = ctx.wake = null;
    }
    if (action === "cancel") {
      ctx.cancelled = run.cancelRequested = true;
      this._killCtx(ctx);
    }
    return { ok: true, runId: id, providerId: run.providerId, paused: run.paused, cancelRequested: run.cancelRequested };
  }

  _runLog(run, message) {
    this.log(message);
    if (!run) return;
    const line = `[${hhmmss()}] ${message}`;
    run.logTail.push(line);
    if (run.logTail.length > 120) run.logTail.splice(0, run.logTail.length - 120);
  }

  _appendLedger(rows) {
    const list = Array.isArray(rows) ? rows : [rows];
    if (!list.length) return;
    try {
      fs.mkdirSync(this.configDir, { recursive: true });
      fs.appendFileSync(path.join(this.configDir, LEDGER_FILE), list.map((row) => JSON.stringify(row)).join("\n") + "\n", "utf8");
    } catch {
      // 账本只是旁路观测，写失败不影响检测结果。
    }
  }

  _saveLatestDetails() {
    // 早期版本可能只留下最近明细。覆盖它之前，先把仍在历史中的那轮补归档。
    const recent = readJson(this.detailsFile, null);
    if (recent?.providers && this.state.history.some((entry) => entry.runId === recent.runId)) {
      const file = path.join(this.detailsDir, `${recent.runId}.json`);
      const archived = readJson(file, null);
      if (archived?.runId !== recent.runId || !archived.providers) {
        fs.mkdirSync(this.detailsDir, { recursive: true });
        writeJsonAtomic(file, recent);
      }
    }
    writeJsonAtomic(this.detailsFile, this.details);
  }

  _pruneDetails() {
    try {
      const files = fs.readdirSync(this.detailsDir).filter((f) => f.endsWith(".json"));
      if (files.length <= MAX_HISTORY) return;
      const recent = [...this.state.history, ...this.state.fallbacks]
        .filter((entry) => entry?.runId)
        .sort((a, b) => b.finishedAt - a.finishedAt);
      const keep = new Set(recent.map((entry) => `${entry.runId}.json`));
      const ordered = [...new Set([...keep, ...files.sort().reverse()])].filter((name) => files.includes(name));
      for (const f of ordered.slice(MAX_HISTORY)) {
        try {
          fs.unlinkSync(path.join(this.detailsDir, f));
        } catch {
          // 忽略单个文件删除失败。
        }
      }
    } catch {
      // 目录不存在等情况直接忽略。
    }
  }

  _detailAdd(run, providerId, entries) {
    const details = this._ctxOf(run).details;
    const bucket = details.providers[providerId] || (details.providers[providerId] = { id: providerId, models: [] });
    bucket.models.push(...entries);
  }

  _applyCounts(summary, candidates, results) {
    let ok = 0;
    let failed = 0;
    let unknown = 0;
    let skipped = 0;
    let untested = 0;
    for (const model of candidates) {
      const r = results.get(model);
      if (!r) {
        untested++;
        continue;
      }
      if (r.kind === "ok") ok++;
      else if (r.kind === "fail") failed++;
      else if (r.kind === "skip") skipped++;
      else unknown++;
    }
    summary.tested = results.size;
    summary.untested = untested;
    summary.ok = ok;
    summary.failed = failed;
    summary.unknown = unknown;
    summary.skipped = skipped;
  }
  _providerFinished(run, summary) {
    summary.untested = Math.max(0, summary.modelsTotal - summary.tested);
    summary.finishedAt = Date.now();
    summary.phase = "done";
    delete run.active[summary.id];
    run.progress.providersDone++;
    if (summary.matched) run.progress.providersMatched = (run.progress.providersMatched || 0) + 1;
    run.progress.modelsTested += summary.tested;
    run.progress.modelsUntested = (run.progress.modelsUntested || 0) + (summary.untested || 0);
    run.progress.modelsOk += summary.ok;
    run.progress.modelsFailed += summary.failed;
    run.progress.modelsUnknown += summary.unknown;
    run.progress.modelsSkipped = (run.progress.modelsSkipped || 0) + summary.skipped;
    if (summary.changed) run.progress.changed++;
    run.heartbeatAt = Date.now();
  }

  async _execute(run, plan, settingsOverride = null) {
    const settings = settingsOverride || this.state.settings;
    const ctx = this._ctxOf(run);
    try {
      // ---- 阶段一：刷新模型目录 ----
      run.phase = "refresh";
      this.persistSoon(true);
      const refreshTasks = plan.filter((x) => !x.pluginCatalog);
      for (const item of plan) {
        if (item.pluginCatalog) {
          run.providers[item.id].phase = "refresh";
        }
      }
      await pool(
        refreshTasks,
        settings.concurrency,
        async (item) => {
          const summary = run.providers[item.id];
          if (ctx.cancelled) {
            item.refresh = "cancelled";
            return;
          }
          run.active[item.id] = "刷新目录";
          summary.phase = "refresh";
          this.persistSoon();
          const res = await this._cli(["provider", "refresh", item.id], { timeoutMs: 90000, ctx });
          run.refreshDone++;
          delete run.active[item.id];
          if (ctx.cancelled && res.aborted) {
            item.refresh = "cancelled";
            return;
          }
          if (res.timedOut) {
            item.refresh = "timeout";
            this._runLog(run, `${item.id} 刷新目录超时`);
          } else if (res.code !== 0) {
            item.refresh = "failed";
            this._runLog(run, `${item.id} 刷新目录失败：${firstError(res)}`);
          } else {
            item.refresh = "ok";
            const line = stripAnsi(res.stdout)
              .split(/\r?\n/)
              .map((s) => s.trim())
              .find((s) => /models from|models?\b/i.test(s) && s.includes("✓"));
            if (line) this._runLog(run, `${item.id} ${line.replace(/^✓\s*/, "")}`);
          }
          this.persistSoon();
        },
        () => ctx.cancelled,
      );

      // 刷新完成后重新读取配置与目录，计算候选。
      const targetMode = settings.mode === "target";
      const fixed = fixedTargets(settings);
      const { providers: afterProviders, plugins: afterPlugins } = readDirectory(this.configDir, Boolean(fixed));
      for (const item of plan) {
        const current = afterProviders.get(item.id);
        const fresh = current || item.provider;
        item.providerAfter = fresh;
        const pe = afterPlugins.get(item.id) || (fixed ? null : item.pluginEntry);
        item.pluginEntry = pe;
        let allCandidates;
        const verified = item.pluginCatalog ? Array.isArray(pe?.models) : item.refresh === "ok";
        if (fixed) {
          // 供应商、插件或目录消失时，不以刷新前的对象、勾选或旧快照代替。
          allCandidates = verified && eligibleProvider(current, settings) ? fixedCatalog(current, pe) : [];
        } else {
          allCandidates = candidatesFor(fresh, pe);
          item.pluginCatalog = Boolean(pe) && allCandidates.length > 0;
        }
        if (targetMode && run.ephemeral) {
          // 手动勾选是精确 ID，不解释大小写或通配符。
          const selected = new Set(settings.targetModels);
          item.candidates = allCandidates.filter((id) => selected.has(id));
        } else {
          item.candidates = selectTargets(settings, fixed, item.id, allCandidates);
        }
        const summary = run.providers[item.id];
        summary.oldPicks = picksOf(item.provider);
        summary.newPicks = picksOf(fresh);
        summary.matched = targetMode ? item.candidates.length > 0 : true;
        summary.modelsTotal = item.candidates.length;
        if (fixed && verified) {
          const matched = new Set(item.candidates);
          summary.unmatchedModels = [...fixed.get(item.id)].filter((id) => !matched.has(id));
          if (summary.unmatchedModels.length) this._runLog(run, `${item.id} 本轮未匹配：${summary.unmatchedModels.join("、")}`);
        }
        summary.untested = summary.modelsTotal;
      }
      run.progress.modelsTotal = plan.reduce((n, x) => n + x.candidates.length, 0);
      if (targetMode) {
        run.matchedProviders = plan.filter((x) => x.candidates.length > 0).length;
        this._runLog(run, `目录刷新完成：${plan.length} 个供应商中 ${run.matchedProviders} 个命中指定模型，共 ${run.progress.modelsTotal} 个待测模型`);
        if (run.matchedProviders === 0) this._runLog(run, "没有任何供应商的目录包含指定模型，本轮不执行检测");
      }

      // ---- 阶段二：检测全部候选并保存选择 ----
      run.phase = "test";
      this.persistSoon(true);
      // 每个模型探测共享一个全局槽位：不同供应商不会等某个供应商的整批检测结束才开始。
      const modelPool = createTaskPool(settings.concurrency, () => ctx.cancelled);
      await pool(
        plan,
        plan.length || 1,
        async (item) => {
          if (ctx.cancelled) {
            const summary = run.providers[item.id];
            if (!summary.finishedAt) {
              summary.status = "cancelled";
              this._providerFinished(run, summary);
              this.persistSoon(true);
            }
            return;
          }
          if (settings.mode === "target") {
            const summary = run.providers[item.id];
            if (item.refresh !== "ok" && !item.pluginCatalog) {
              summary.matched = false;
              summary.status = "refresh_failed";
              summary.error = "刷新目录失败，跳过指定模型检测，保留原勾选";
              summary.newPicks = summary.oldPicks;
              summary.changed = false;
              this._providerFinished(run, summary);
              this._runLog(run, `${item.id} 刷新目录失败，跳过指定模型检测`);
              this.persistSoon(true);
              return;
            }
            if (!item.candidates.length) {
              summary.status = "no_match";
              summary.error = "目录中没有指定模型";
              summary.newPicks = summary.oldPicks;
              summary.changed = false;
              this._providerFinished(run, summary);
              this.persistSoon(true);
              return;
            }
          }
          await this._testProvider(run, item, settings, modelPool);
        },
        () => false,
      );
    } catch (error) {
      run.error = String(error?.message ?? error);
      this._runLog(run, `运行异常：${run.error}`);
    } finally {
      // 收尾：未完成的供应商标记为已取消/出错。
      for (const item of plan) {
        const summary = run.providers[item.id];
        if (!summary.finishedAt) {
          if (summary.status === "pending" || summary.status === "refresh" || summary.status === "running" || summary.phase !== "done") {
            summary.status = ctx.cancelled ? "cancelled" : run.error ? "error" : "cancelled";
            summary.error = item.workerError || summary.error || run.error || (ctx.cancelled ? "运行被取消" : "未执行");
            summary.phase = "done";
            summary.newPicks = picksOf(item.providerAfter || item.provider);
            this._providerFinished(run, summary);
          }
        }
      }

      for (const item of plan) {
        const summary = run.providers[item.id];
        summary.refresh = item.refresh;
        if (!summary.untested) continue;
        const tested = new Set(ctx.details.providers[item.id]?.models?.map((model) => model.id));
        summary.untestedModels = item.candidates.filter((model) => !tested.has(model));
      }
      const finishedAt = Date.now();
      const summaries = plan.map((it) => run.providers[it.id]);
      const counts = {
        providers: plan.length,
        providersChanged: summaries.filter((s) => s.changed).length,
        providersMatched: summaries.filter((s) => s.matched).length,
        modelsTotal: summaries.reduce((n, s) => n + (Number(s.modelsTotal) || 0), 0),
        modelsTested: summaries.reduce((n, s) => n + (Number(s.tested) || 0), 0),
        modelsOk: summaries.reduce((n, s) => n + (Number(s.ok) || 0), 0),
        modelsFailed: summaries.reduce((n, s) => n + (Number(s.failed) || 0), 0),
        modelsUnknown: summaries.reduce((n, s) => n + (Number(s.unknown) || 0), 0),
        modelsSkipped: summaries.reduce((n, s) => n + (Number(s.skipped) || 0), 0),
        modelsUntested: summaries.reduce((n, s) => n + (Number(s.untested) || 0), 0),
        durationMs: finishedAt - run.startedAt,
      };
      const status = ctx.cancelled ? "cancelled" : run.error ? "error" : "done";
      const record = {
        runId: run.id,
        providerId: run.ephemeral ? run.providerId : null,
        trigger: run.trigger,
        status,
        startedAt: run.startedAt,
        finishedAt,
        durationMs: counts.durationMs,
        counts,
        mode: run.mode || "all",
        targetModels: run.targetModels || [],
        targetPairs: run.targetPairs ?? null,
        providersMatched: counts.providersMatched,
        providers: summaries,
        backup: run.backup,
        error: run.error || "",
      };
      if (run.ephemeral) {
        // 手动结果页的「检测全部模型」：只保存到补测记录，不改定时体检的 last、history 与下次运行时间。
        this.state.fallbacks = Array.isArray(this.state.fallbacks) ? this.state.fallbacks : [];
        this.state.fallbacks.unshift(record);
        if (this.state.fallbacks.length > 10) this.state.fallbacks.length = 10;
      } else {
        // 逐轮文件保存供应商汇总（包括零结果的供应商），避免轮询状态时传输整份明细。
        this.details.summaries = summaries;
        const previous = this.finishedRuns();
        this.state.last = record;
        const { providers, ...summary } = record;
        this.state.history = [summary, ...previous.map((item) => {
          if (!item.archived) return item; // 旧 last 或明细写失败，保留可恢复的供应商信息。
          const { providers, ...compact } = item;
          return compact;
        })].slice(0, MAX_HISTORY);
        this.state.settings.nextRunAt = this.state.settings.auto ? finishedAt + this.state.settings.intervalHours * 3600 * 1000 : null;
      }
      try {
        fs.mkdirSync(this.detailsDir, { recursive: true });
        writeJsonAtomic(path.join(this.detailsDir, `${run.id}.json`), ctx.details);
        if (!run.ephemeral) record.archived = true;
      } catch (error) {
        this.log(`写入逐模型结果失败：${error?.message ?? error}`);
      }
      if (!run.ephemeral) {
        try {
          this._saveLatestDetails();
        } catch (error) {
          this.log(`写入最近明细失败：${error?.message ?? error}`);
        }
      }
      this._pruneDetails();
      // 账本：每轮汇总追加一行，和手动体检的 attempt/summary 共用同一个 JSONL。
      try {
        this._appendLedger([
          {
            ts: new Date(finishedAt).toISOString(),
            runId: run.id,
            kind: "summary",
            source: run.ephemeral ? "fallback" : "auto",
            startedAt: new Date(run.startedAt).toISOString(),
            finishedAt: new Date(finishedAt).toISOString(),
            durationMs: counts.durationMs,
            status,
            mode: run.mode || "all",
            targetModels: run.targetModels || [],
            targetPairs: run.targetPairs ?? null,
            counts,
            error: run.error || "",
          },
        ]);
      } catch {
        // 账本写入失败不影响本轮收尾。
      }
      if (this.state.run?.id === run.id) this.state.run = null;
      this.saveState();
      const dur = Math.round(counts.durationMs / 1000);
      this.log(
        `运行结束（${status === "cancelled" ? "已取消" : status === "error" ? "出错" : "完成"}）：${run.mode === "target" ? `指定模型（${targetLabel(run)}）命中 ${counts.providersMatched} 个供应商，` : ""}${counts.modelsOk} 可用 / ${counts.modelsFailed} 不可用 / ${counts.modelsUnknown} 未判定${counts.modelsUntested ? ` / ${counts.modelsUntested} 未测` : ""}，${counts.providersChanged} 个供应商的选择有变化，耗时 ${Math.floor(dur / 60)} 分 ${dur % 60} 秒`,
      );
      if (!run.ephemeral) this.mainRunning = false;
      this._removeCtx(run);
      if (this.activeRuns.size === 0 && !this.mainRunning) this._releaseRunLock();
    }
  }

  async _testProvider(run, item, settings, modelPool = null) {
    const ctx = this._ctxOf(run);
    const summary = run.providers[item.id];
    const provider = item.providerAfter || item.provider;
    const candidates = item.candidates || [];
    const oldPicks = picksOf(provider);
    const startedAt = Date.now();
    summary.startedAt = startedAt;
    summary.phase = "test";
    summary.oldPicks = picksOf(item.provider);
    summary.newPicks = oldPicks;
    summary.modelsTotal = candidates.length;
    run.active[item.id] = "检测模型";
    this.persistSoon(true);

    const finish = async (status, error = "") => {
      summary.status = status;
      summary.error = error;
      summary.ms = Date.now() - startedAt;
      this._providerFinished(run, summary);
      const icon = status === "ok" ? "全部可用" : status === "partial" ? "部分可用" : status === "no_valid" ? "无可用" : status;
      this._runLog(
        run,
        `${item.id} ${icon}：可用 ${summary.ok} / 不可用 ${summary.failed} / 未判定 ${summary.unknown}${summary.changed ? ` · 勾选 ${summary.oldPicks.length} → ${summary.newPicks?.length}` : ""}${error ? ` · ${error}` : ""}`,
      );
      this.persistSoon(true);
    };

    const saveFailed = async (error) => {
      // 多批写入中途失败时，不能假定前几批也已回滚。
      const actual = readProviderState(this.configDir, { keyed: Boolean(settings.targetPairs) }).map.get(item.id);
      summary.newPicks = actual ? picksOf(actual) : null;
      summary.changed = actual ? !samePicks(summary.oldPicks, summary.newPicks) : null;
      await finish(ctx.cancelled ? "cancelled" : "save_failed", `保存勾选失败：${error}`);
    };

    if (candidates.length === 0) {
      await finish("no_models", "刷新后没有候选模型");
      return;
    }

    const results = new Map();
    let aborted = null;
    let chunkSize = settings.chunkSize;
    let idx = 0;
    let useNative = nativeStreamProvider(provider);
    const taskPool = modelPool || createTaskPool(settings.concurrency || 4, () => ctx.cancelled);
    const scheduleModel = (task) => taskPool.run(task, item.id);

    while (idx < candidates.length) {
      if (ctx.cancelled) {
        aborted = "cancelled";
        break;
      }
      const chunk = candidates.slice(idx, idx + chunkSize);
      run.active[item.id] = useNative
        ? `流式检测 ${idx + 1}-${idx + chunk.length}/${candidates.length}`
        : `检测 ${idx + 1}-${idx + chunk.length}/${candidates.length}`;
      const chunkStarted = Date.now();
      const pending = chunk.map(async (model) => {
        let parsed;
        let meta;
        while (!parsed) {
          const outcome = await scheduleModel(async () => {
            while (ctx.pauseGate) await ctx.pauseGate;
            if (ctx.cancelled) return { skipped: true };
            if (useNative) {
              const out = await this._streamChunk(run, item, provider, [model]);
              if (out.unsupported) return { unsupported: true };
              return {
                parsed: out.results,
                meta: { timedOut: false, aborted: out.cancelled, durationMs: out.durationMs, error: null },
              };
            }
            const res = await this._cli(["provider", "test", item.id, model], { timeoutMs: 100000, ctx });
            const text = stripAnsi(res.stdout) + (stripAnsi(res.stderr) ? `\n${stripAnsi(res.stderr)}` : "");
            return { parsed: parseTestOutput(text, [model]), meta: res };
          });
          if (outcome?.skipped) return null;
          if (outcome?.unsupported) {
            if (useNative) this._runLog(run, `${item.id} 不走网关原生流式探测（需要 API Key），改用 Magpie CLI 检测`);
            useNative = false;
            continue;
          }
          parsed = outcome.parsed;
          meta = outcome.meta;
        }
        return { model, parsed, meta };
      });
      // 单家补测串行执行，逐个展示已完成的结果，避免暂停时整批进度卡在上一次计数。
      // 立即为所有任务挂上拒绝处理；批次结束后仍按原规则判断熔断。
      const outcomes = run.ephemeral
        ? pending.map((task) => task.then((value) => ({ status: "fulfilled", value }), (reason) => ({ status: "rejected", reason })))
        : await Promise.allSettled(pending);

      const entries = [];
      let chunkNotAsked = 0;
      let chunkAuth = 0;
      let chunkTransient = 0;
      let chunkTimedOut = false;
      for (const result of outcomes) {
        const outcome = run.ephemeral ? await result : result;
        if (outcome.status === "rejected") {
          aborted = "error";
          summary.error = item.workerError = String(outcome.reason?.message || outcome.reason);
          continue;
        }
        if (!outcome.value) {
          aborted = aborted || "cancelled";
          continue;
        }
        const { model, parsed, meta } = outcome.value;
        const r = parsed.get(model);
        if (!r || /^not asked\b/i.test(r.error || "")) {
          chunkNotAsked++;
          if (!ctx.cancelled) summary.error ||= meta.timedOut ? "检测超时，部分模型无结果" : "部分模型未返回检测结果";
          continue;
        }
        const kind = classifyResult(r);
        if (kind === "auth") chunkAuth++;
        if (kind === "unknown" && (r.status === 429 || r.status === 402 || /rate.?limit|quota|too many/i.test(r.error || ""))) {
          chunkTransient++;
        }
        if (meta.timedOut) chunkTimedOut = true;
        const entry = {
          id: model,
          ok: r.ok,
          kind,
          protocol: r.protocol || null,
          ms: r.ms || 0,
          httpStatus: r.status || 0,
          error: r.ok ? "" : String(r.error || "").slice(0, 600),
        };
        results.set(model, entry);
        entries.push(entry);
        if (run.ephemeral) {
          this._detailAdd(run, item.id, [entry]);
          summary.tested++;
          summary.untested--;
          if (kind === "ok") summary.ok++;
          else if (kind === "fail") summary.failed++;
          else if (kind === "skip") summary.skipped++;
          else summary.unknown++;
        }
      }
      if (entries.length) {
        if (!run.ephemeral) this._detailAdd(run, item.id, entries);
        const ts = nowIso();
        this._appendLedger(
          entries.map((e) => ({
            ts,
            runId: run.id,
            kind: "attempt",
            source: run.ephemeral ? "fallback" : "auto",
            providerId: item.id,
            modelId: `${item.id}/${e.id}`,
            protocol: e.protocol || null,
            transport: String(e.protocol || "").endsWith("-stream") ? "stream" : "cli",
            resultClass: e.kind,
            httpStatus: e.httpStatus || null,
            latencyMs: e.ms,
            detail: e.error || "",
          })),
        );
      }
      idx += chunk.length;
      this._applyCounts(summary, candidates, results);
      this.persistSoon();

      const completeChunk = entries.length === chunk.length;
      const isFirstChunk = completeChunk && idx === chunk.length;
      if (isFirstChunk) {
        if (chunkAuth >= Math.min(2, chunk.length)) {
          aborted = "auth_failed";
          summary.error = `认证/权限失败（${chunkAuth} 个模型报 401/403）`;
          break;
        }
        if (chunkTransient >= Math.max(2, Math.ceil(chunk.length * 0.6))) {
          aborted = "rate_limited";
          summary.error = `首批 ${chunk.length} 个模型中 ${chunkTransient} 个被限流/额度拒绝`;
          break;
        }
      } else if (completeChunk && chunkAuth === chunk.length && chunk.length >= 2) {
        aborted = "auth_failed";
        summary.error = "整批模型认证/权限失败";
        break;
      }
      if (!useNative) {
        const chunkDurationMs = Date.now() - chunkStarted;
        if (chunkTimedOut || chunkNotAsked > 0) {
          chunkSize = Math.max(4, Math.floor(chunkSize / 2));
        } else if (chunkDurationMs < 15000 && chunkSize < settings.chunkSize) {
          chunkSize = Math.min(settings.chunkSize, chunkSize + 4);
        }
      }
      if (aborted || ctx.cancelled) break;
    }

    this._applyCounts(summary, candidates, results);
    if (!aborted && summary.untested) aborted = "incomplete";
    // 最后一个在途请求结束时若仍暂停，也必须等到继续才允许写回。
    while (ctx.pauseGate) await ctx.pauseGate;
    if (ctx.cancelled) aborted = "cancelled";
    if (run.ephemeral && !aborted) run.phase = "save";

    if (aborted) {
      summary.newPicks = oldPicks;
      summary.changed = false;
      await finish(aborted, summary.error || (aborted === "cancelled" ? "运行被取消" : ""));
      return;
    }

    if (item.refresh !== "ok" && !item.pluginCatalog) {
      summary.newPicks = oldPicks;
      summary.changed = false;
      await finish("refresh_failed", `刷新目录失败（${item.refresh === "timeout" ? "超时" : "命令失败"}），保留原勾选`);
      return;
    }

    // 只勾选本轮通过的模型；可选保留旧勾选里的未判定/跳过模型。
    const okSet = new Set();
    for (const [model, r] of results) if (r.kind === "ok") okSet.add(model);
    if (settings.mode === "target") {
      const clean = summary.failed === 0 && summary.unknown === 0;
      if (okSet.size === 0) {
        summary.newPicks = oldPicks;
        summary.changed = false;
        await finish("no_valid", oldPicks.length ? "指定模型未通过检测，保留原勾选" : "指定模型未通过检测");
        return;
      }
      if (settings.targetAddPicks === false) {
        summary.newPicks = oldPicks;
        summary.changed = false;
        await finish(clean ? "ok" : "partial");
        return;
      }
      // 指定模型模式只追加通过的指定模型，不删除供应商原有的其他勾选。
      const targetPicks = [...oldPicks];
      for (const m of candidates) {
        if (okSet.has(m) && !targetPicks.includes(m)) targetPicks.push(m);
      }
      summary.newPicks = targetPicks;
      if (samePicks(targetPicks, oldPicks)) {
        summary.changed = false;
        await finish(clean ? "ok" : "partial");
        return;
      }
      const targetSaved = await this._savePicks(item.id, targetPicks, ctx, oldPicks.length);
      if (!targetSaved.ok) {
        await saveFailed(targetSaved.error);
        return;
      }
      summary.newPicks = targetSaved.picks ?? targetPicks;
      summary.changed = !samePicks(oldPicks, summary.newPicks);
      await finish(clean ? "ok" : "partial");
      return;
    }
    const newPicks = [];
    const used = new Set();
    for (const m of oldPicks) {
      if (okSet.has(m)) {
        newPicks.push(m);
        used.add(m);
      }
    }
    if (settings.keepUnknown) {
      for (const m of oldPicks) {
        if (used.has(m)) continue;
        const r = results.get(m);
        if (!r || r.kind === "skip" || r.kind === "unknown") {
          newPicks.push(m);
          used.add(m);
        }
      }
    }
    for (const m of candidates) {
      if (okSet.has(m) && !used.has(m)) {
        newPicks.push(m);
        used.add(m);
      }
    }

    const validCount = okSet.size;
    if (validCount === 0) {
      summary.newPicks = oldPicks;
      summary.changed = false;
      await finish("no_valid", oldPicks.length ? "没有模型通过检测，保留原勾选" : "没有模型通过检测");
      return;
    }

    summary.newPicks = newPicks;
    if (samePicks(newPicks, oldPicks)) {
      summary.changed = false;
      const clean = summary.failed === 0 && summary.unknown === 0;
      await finish(clean ? "ok" : "partial");
      return;
    }

    const saved = await this._savePicks(item.id, newPicks, ctx);
    if (!saved.ok) {
      await saveFailed(saved.error);
      return;
    }
    summary.changed = true;
    const clean = summary.failed === 0 && summary.unknown === 0;
    await finish(clean ? "ok" : "partial");
  }

  // ---- 定时调度 ----

  startScheduler() {
    if (!this.isLeader) return;
    if (this.schedulerTimer) return;
    this.schedulerTimer = setInterval(() => this.tick(), 15000);
    setTimeout(() => this.tick(), 3000);
  }

  stopScheduler() {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  tick() {
    try {
      if (!this.isLeader) return;
      if (this.running || this.state.run) return;
      const s = this.state.settings;
      if (!s.auto) return;
      if (!s.nextRunAt) {
        s.nextRunAt = Date.now() + 10 * 60 * 1000;
        this.saveState();
        return;
      }
      if (Date.now() >= s.nextRunAt) {
        try {
          this.startRun("schedule");
        } catch (error) {
          this.log(`定时启动失败：${error?.message ?? error}`);
          // 避免每秒重试：延后一分钟。
          s.nextRunAt = Date.now() + 60 * 1000;
          this.saveState();
        }
      }
    } catch (error) {
      this.logFn("error", `调度检查出错：${error?.message ?? error}`);
    }
  }

  getDetails(runId) {
    const active = this.activeRuns.get(runId);
    if (active && active.ctx) {
      return { runId, providers: active.ctx.details?.providers || {}, live: true };
    }
    if (this.state.run?.id === runId && this.details.runId === runId) {
      return { runId, providers: this.details.providers, live: true };
    }
    if (!/^[A-Za-z0-9_-]+$/.test(String(runId || ""))) return { runId, providers: {}, live: false, missing: true };
    for (const file of [path.join(this.detailsDir, `${runId}.json`), this.detailsFile]) {
      const doc = readJson(file, null);
      if (doc?.runId === runId && doc.providers && typeof doc.providers === "object" && !Array.isArray(doc.providers)) {
        return { runId, providers: doc.providers, summaries: doc.summaries, live: false };
      }
    }
    return { runId, providers: {}, live: false, missing: true };
  }

  getLogs(limit = 200) {
    const n = Math.max(1, Math.min(500, Number(limit) || 200));
    const lines = [];
    if (this.state.run?.logTail?.length) lines.push(...this.state.run.logTail);
    if (this.logLines.length) {
      const tail = this.logLines.slice(-n);
      // 优先返回本次运行的日志尾部；无运行时返回最近日志。
      return this.state.run ? lines.slice(-n) : tail;
    }
    return lines.slice(-n);
  }
}
