// 读取 Magpie 配置/模型目录、调用 magpie CLI 的底层工具。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";

export const DEFAULT_SETTINGS = {
  auto: true,
  intervalHours: 24,
  nextRunAt: null,
  includeOff: false,
  concurrency: 2,
  chunkSize: 16,
  keepUnknown: false,
  providers: [],
  mode: "all",
  targetModels: [],
  targetPairs: null, // null 沿用旧规则；数组（包括空数组）只按原始配对执行。
  targetAddPicks: true,
};

export const SETTING_LIMITS = {
  intervalHours: { min: 1, max: 168 },
  concurrency: { min: 1, max: 4 },
  chunkSize: { min: 2, max: 32 },
};

export function resolveConfigDir(explicit) {
  if (explicit && typeof explicit === "string") return explicit;
  if (process.env.MAGPIE_CONFIG_DIR) return process.env.MAGPIE_CONFIG_DIR;
  return path.join(os.homedir(), ".config", "magpie");
}

export function modelsCacheDir() {
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(base, "magpie", "models");
}

export function findMagpieBin() {
  const candidates = [];
  if (process.env.MAGPIE_BIN) candidates.push(process.env.MAGPIE_BIN);
  try {
    const which = process.platform === "win32" ? "where.exe" : "which";
    const out = execFileSync(which, ["magpie"], { encoding: "utf8", timeout: 3000, windowsHide: true });
    const found = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    // 优先 .exe，避免选中同目录的 .com 包装器时行为不一致。
    found.sort((a, b) => Number(!/\.exe$/i.test(a)) - Number(!/\.exe$/i.test(b)));
    candidates.push(...found);
  } catch {
    // PATH 里没有就继续找安装目录。
  }
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    candidates.push(path.join(local, "Programs", "magpie", "magpie.exe"));
    candidates.push(path.join(local, "Programs", "magpie", "magpie.com"));
  }
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c)) return c;
    } catch {
      // 忽略
    }
  }
  return process.platform === "win32" ? "magpie.exe" : "magpie";
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  try {
    fs.renameSync(tmp, file);
  } catch {
    try {
      fs.copyFileSync(tmp, file);
    } finally {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // 忽略
      }
    }
  }
}

export function stripAnsi(s) {
  return String(s ?? "").replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
}

// 读取和管理共用同一套 ID 解析。保留原对象和位置，写入时不改变配置形态。
export function providerEntries(doc) {
  if (!doc || typeof doc !== "object") return [];
  const collection = doc.providers && typeof doc.providers === "object" ? doc.providers : doc;
  const entries = [];
  for (const [key, item] of Object.entries(collection)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const id = typeof item.id === "string" && item.id ? item.id : Array.isArray(collection) ? "" : key;
    if (id) entries.push({ id, item, key, collection });
  }
  return entries;
}

function providerListOf(doc) {
  return providerEntries(doc).map(({ id, item }) => item.id === id ? item : { ...item, id });
}

// 仅签到的插件供应商不参与任何检测范围（与手动体检保持一致）。
export function isExcludedProvider(provider) {
  if (!provider || provider.hidden === true) return true;
  const id = String(provider.id || "").trim().toLowerCase();
  const name = String(provider.name || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (id === "api-checkin") return true;
  return /^api[\s_-]*签到$/.test(name) || /^api[\s_-]*check[\s-]*in$/.test(name);
}

export function readProviderState(configDir) {
  const file = path.join(configDir, "providers.json");
  const doc = readJson(file, { providers: [] });
  const list = providerListOf(doc);
  const map = new Map(list.map((p) => [p.id, p]));
  return { file, doc, list, map };
}

export function readPluginProviders(configDir) {
  const doc = readJson(path.join(configDir, "plugin-providers.json"), []);
  const list = providerListOf(doc);
  return new Map(list.map((p) => [p.id, p]));
}

export function pickModelId(m) {
  if (typeof m === "string") return m.trim();
  if (!m || typeof m !== "object") return "";
  const value = [m.id, m.ID, m.model, m.Name, m.name].find((v) => typeof v === "string" && v.trim());
  return value?.trim() || "";
}

export function readLiveModels(configDir, providerId) {
  void configDir;
  return liveCatalog(providerId) ?? [];
}

function liveCatalog(providerId) {
  const file = path.join(modelsCacheDir(), `${providerId}.json`);
  if (!fs.existsSync(file)) return null;
  const doc = readJson(file, null);
  const arr = Array.isArray(doc) ? doc : Array.isArray(doc?.models) ? doc.models : [];
  const seen = new Set();
  const out = [];
  for (const m of arr) {
    const id = pickModelId(m);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function pluginModelIds(entry) {
  if (!entry || !Array.isArray(entry.models)) return [];
  const seen = new Set();
  const out = [];
  for (const m of entry.models) {
    const id = pickModelId(m);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function picksOf(provider) {
  return Array.isArray(provider?.models) ? provider.models.map(pickModelId).filter(Boolean) : [];
}

// CLI setter 整表替换，只能表达模型 ID。读取目录可容错，写入与读回不能丢弃未知项或附加配置。
export function cliPickIds(models = []) {
  if (!Array.isArray(models)) throw new Error("模型勾选不是列表，无法安全保存");
  return models.map((entry) => {
    const id = pickModelId(entry);
    if (!id) throw new Error("无法识别勾选的模型 ID，保留原配置");
    if (typeof entry === "object" && Object.keys(entry).length !== 1) {
      throw new Error("模型勾选包含额外字段，CLI 无法完整保存");
    }
    const raw = typeof entry === "string" ? entry : Object.values(entry)[0];
    if (id.includes(",")) throw new Error("模型 ID 含逗号，无法用 CLI 安全保存");
    if (id !== raw || /[\x00-\x1f]/.test(id)) throw new Error("模型 ID 含特殊空白或控制字符，无法安全保存");
    return id;
  });
}

// 隐藏标记只写入 providers.json；插件目录和缓存仍可能保留同一 ID 的模型。
export function readCatalogProviders(dir) {
  const { list } = readProviderState(dir);
  const plugins = [...readPluginProviders(dir).values()];
  const excluded = new Set([...list, ...plugins].filter(isExcludedProvider).map((p) => p.id));
  const visible = (p) => !excluded.has(p.id);
  return { providers: list.filter(visible), plugins: plugins.filter(visible), excluded };
}

/**
 * 自动补全用的模型目录：聚合所有供应商的当前勾选、pickedFrom、账号模型、live 缓存和插件模型。
 * 返回 [{ id, providers: [供应商名...] }]（去重、按名称自然排序）。
 */
export function modelCatalog(dir) {
  const map = new Map();
  const add = (raw, providerName) => {
    const id = pickModelId(raw);
    if (!id || id.length > 200) return;
    if (!map.has(id)) map.set(id, new Set());
    if (providerName) map.get(id).add(providerName);
  };
  const { providers, plugins } = readCatalogProviders(dir);
  for (const p of providers) {
    const name = (typeof p.name === "string" && p.name.trim()) || p.id;
    for (const id of picksOf(p)) add(id, name);
    for (const m of Array.isArray(p.pickedFrom) ? p.pickedFrom : []) add(m, name);
    if (p.accountModels && typeof p.accountModels === "object") {
      for (const arr of Object.values(p.accountModels)) {
        if (Array.isArray(arr)) for (const m of arr) add(m, name);
      }
    }
    for (const id of readLiveModels(dir, p.id)) add(id, name);
  }
  for (const entry of plugins) {
    const name = (typeof entry.name === "string" && entry.name.trim()) || entry.id;
    for (const m of pluginModelIds(entry)) add(m, name);
  }
  return [...map.entries()]
    .map(([id, names]) => ({ id, providers: [...names].slice(0, 8) }))
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: "base" }));
}

/**
 * 候选模型顺序：当前勾选 → live 目录 → 插件目录 →（两者都没有时）pickedFrom 旧快照。
 */
export function candidatesFor(provider, pluginEntry) {
  const seen = new Set();
  const out = [];
  const add = (id) => {
    if (typeof id !== "string") return;
    const v = id.trim();
    if (!v || seen.has(v)) return;
    seen.add(v);
    out.push(v);
  };
  for (const id of picksOf(provider)) add(id);
  const live = readLiveModels("", provider.id);
  const plugin = pluginModelIds(pluginEntry);
  for (const id of live) add(id);
  for (const id of plugin) add(id);
  if (live.length === 0 && plugin.length === 0) {
    const snap = Array.isArray(provider?.pickedFrom) ? provider.pickedFrom : [];
    for (const entry of snap) add(pickModelId(entry));
  }
  return out;
}

/** 固定清单以当前目录为准；没有缓存时允许从本地信息预选，但派发前必须有目录确认。 */
export function fixedCatalog(provider, pluginEntry, preview = false) {
  if (Array.isArray(pluginEntry?.models)) return pluginModelIds(pluginEntry);
  const live = liveCatalog(provider.id);
  if (live !== null || !preview) return live ?? [];
  const accounts = Object.values(provider.accountModels || {}).filter(Array.isArray).flat();
  return [...new Set([...candidatesFor(provider, null), ...accounts.map(pickModelId).filter(Boolean)])];
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 模型 ID 是否匹配指定模式：大小写不敏感的精确匹配，支持 `*` 通配。 */
export function modelMatchesPattern(id, pattern) {
  const model = String(id ?? "");
  const pat = String(pattern ?? "").trim();
  if (!model || !pat) return false;
  if (!pat.includes("*")) return model.toLowerCase() === pat.toLowerCase();
  const source = pat.split("*").map(escapeRegExp).join(".*");
  try {
    return new RegExp(`^${source}$`, "i").test(model);
  } catch {
    return false;
  }
}

/** 从候选目录里筛出匹配指定模型模式的模型（保持目录顺序）。 */
export function targetCandidates(candidates, targets) {
  const list = Array.isArray(targets) ? targets.filter((t) => typeof t === "string" && t.trim()) : [];
  if (!list.length) return [];
  return (Array.isArray(candidates) ? candidates : []).filter((id) => list.some((pat) => modelMatchesPattern(id, pat)));
}

/** 该供应商是否只有插件目录（没有可刷新的远程/预设目录）。 */
export function isPluginCatalogProvider(pluginEntry) {
  return Boolean(pluginEntry);
}

/** 解析 `magpie provider test` 的输出。返回 Map(model → 结果)。 */
export function parseTestOutput(text, expected = []) {
  const lines = stripAnsi(text).split(/\r?\n/);
  const results = new Map();
  const expectedSet = new Set(expected);
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const m = line.match(/^\s*([✓✗])\s+(.*)$/);
    if (!m) continue;
    const ok = m[1] === "✓";
    const body = m[2];
    if (ok) {
      const mm = body.match(/^(?:(\S+)\s+)?(\d+)\s*ms\s+·\s+(.+)$/);
      if (!mm) continue;
      const proto = mm[1] && !/^\d+$/.test(mm[1]) ? mm[1] : null;
      const model = mm[3].trim();
      results.set(model, { ok: true, model, protocol: proto, ms: Number(mm[2]), status: 0, error: "" });
    } else {
      const cut = body.indexOf(" · ");
      if (cut < 0) continue;
      const head = body.slice(0, cut).trim();
      let rest = body.slice(cut + 3).trim();
      const tokens = head.split(/\s+/).filter(Boolean);
      let proto = null;
      let model = "";
      // 先看 head 里是否直接出现了候选模型名（模型名通常不含空格）。
      const hit = tokens.find((t) => expectedSet.has(t));
      if (hit) {
        model = hit;
        const idx = tokens.indexOf(hit);
        proto = idx > 0 ? tokens[0] : null;
      } else if (tokens.length >= 2) {
        proto = tokens[0];
        model = tokens.slice(1).join(" ");
      } else {
        model = tokens[0] || "";
      }
      let status = 0;
      const sm = rest.match(/^(\d{3})\s+·\s+([\s\S]*)$/);
      if (sm) {
        status = Number(sm[1]);
        rest = sm[2];
      }
      if (model && !results.has(model)) {
        results.set(model, { ok: false, model, protocol: proto, ms: 0, status, error: rest });
      }
    }
  }
  return results;
}

/** 对失败信息做保守分类：ok 之外的 kind 决定是否保留旧勾选。 */
export function classifyFailure(error, status = 0) {
  const e = String(error ?? "").trim();
  const low = e.toLowerCase();
  const st = Number(status) || 0;

  if (/not asked:/i.test(e)) return "unknown";
  if (/is disabled in magpie/i.test(e)) return "skip";
  if (/can't be sent a test request|cannot be sent a test request/i.test(e)) return "skip";
  if (/^not asked/i.test(e)) return "unknown";

  // 供应商级认证/配置问题：整家停下来，保留原勾选。
  if (st === 401) return "auth";
  if (st === 403) {
    if (/quota|insufficient|billing|credits?|funds|余额不足|额度|rate.?limit|too many requests/i.test(e)) return "unknown";
    if (/invalid.*(api )?key|unauthorized|forbidden|permission denied|access denied|authentication|credential|token (expired|invalid)|login|sign in|not allowed for user type|not allowed for (this )?account|账户|无权限|未授权/i.test(e)) {
      if (/not allowed for user type|not allowed for (this )?account/i.test(e)) return "fail";
      return "auth";
    }
    return "fail";
  }
  if (/no key is on for this endpoint|no key (that's on|is on)|api key.*(missing|invalid|not set)|missing.*(api )?key|invalid.*(api )?key|authentication failed|unauthorized|token expired|re-?login|sign in (again|to)/i.test(e)) {
    return "auth";
  }
  if (/every account that's on is set not to serve|no key that's on sees this model|every key that's on is set not to serve/i.test(e)) {
    return "fail";
  }

  // 额度/限流：不确定，保留旧勾选。
  if (st === 429 || st === 402) return "unknown";
  if (/rate.?limit|too many requests|quota|insufficient.*(balance|credit|funds|quota)|exceeded.*(limit|quota)|billing|suspended|余额不足|额度|限流|请求过多/i.test(e)) {
    return "unknown";
  }

  // 网络/超时/服务端：不确定。
  if (st >= 500 && st < 600) return "unknown";
  if (/timed? ?out|timeout|deadline exceeded|context deadline|connection|connect|network|no such host|refused|reset by peer|unexpected eof|eof\b|socket|proxy|tls|certificate|unreachable|dns|temporary failure/i.test(e)) {
    return "unknown";
  }

  // 明确的模型级失败。
  const modelWords = /model|模型/i.test(e);
  if (st === 400 || st === 404 || st === 422) {
    if (modelWords || /not found|does not exist|unsupported|not supported|deprecated|not available|not allowed|no such|unknown|invalid/i.test(e)) {
      return "fail";
    }
    return "unknown";
  }
  if (/model.*(not found|does not exist|not supported|unsupported|not available|not allowed|is disabled|unknown model|invalid model|no such model|deprecated|not served)|no such model|does not support|unsupported model|unknown model|invalid model/i.test(e)) {
    return "fail";
  }
  if (!st && /not found|does not exist|unsupported|not supported|not available/i.test(low)) return "fail";
  return "unknown";
}

export function classifyResult(r) {
  if (r.ok) return "ok";
  return classifyFailure(r.error, r.status);
}

// ---- 流式小任务探测（走网关原生透传，只对 API Key 供应商可用） ----

export const STREAM_PROBE_PROMPT = "1+1=? 只回答数字，然后说：叮咚鸡";
export const STREAM_PROBE_MAX_TOKENS = 64;

/** 从显式地址或 gateway.json 解析本机网关地址（通配地址换成 127.0.0.1）。 */
export function gatewayBase(configDir, addrOverride = "") {
  let addr = String(addrOverride || "").trim();
  if (!addr) {
    try {
      const gw = readJson(path.join(configDir, "gateway.json"), {});
      addr = String(gw?.addr ?? gw?.listen ?? "").trim();
    } catch {
      addr = "";
    }
  }
  if (!addr || /^(?:unix|pipe)[:\\/]/i.test(addr)) return "http://127.0.0.1:3425";
  let raw = addr;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `http://${raw}`;
  return raw.replace(/^https?:\/\/(?:\[::\]|0\.0\.0\.0|::|\*)/i, (m) => (m.toLowerCase().startsWith("https") ? "https://127.0.0.1" : "http://127.0.0.1")).replace(/\/+$/, "");
}

function urlPathname(urlString) {
  try {
    return new URL(urlString).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function messageOfError(obj) {
  if (!obj || typeof obj !== "object") return "";
  const err = obj.error;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (err && typeof err === "object") {
    const m = err.message || err.msg || err.detail || err.error;
    if (typeof m === "string" && m.trim()) return m.trim();
    if (err.code != null) return `错误 ${err.code}`;
  }
  if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim();
  if (typeof obj.detail === "string" && obj.detail.trim()) return obj.detail.trim();
  return "";
}

function extractApiError(text, status) {
  const raw = String(text ?? "").replace(/\0/g, "").trim();
  if (raw) {
    try {
      const obj = JSON.parse(raw);
      const msg = messageOfError(obj);
      if (msg) return msg;
    } catch {
      // 不是纯 JSON，继续从 SSE/HTML 里找。
    }
    const m = raw.match(/"message"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (m) {
      try {
        const decoded = JSON.parse(`"${m[1]}"`);
        if (decoded) return String(decoded);
      } catch {
        // 忽略
      }
    }
    const clean = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (clean) return clean.slice(0, 500);
  }
  return `HTTP ${status}`;
}

function streamEventError(obj) {
  if (!obj || typeof obj !== "object") return "";
  const t = typeof obj.type === "string" ? obj.type : "";
  if (obj.error != null && obj.error !== false) {
    return messageOfError(obj) || "stream error";
  }
  if (t === "error" || t === "response.failed") {
    return messageOfError(obj) || messageOfError(obj.response) || "stream error";
  }
  return "";
}

/** 判断一个流式事件是否已经出现模型输出（正文/思考/工具调用都算）。 */
function hasStreamOutput(obj) {
  if (!obj || typeof obj !== "object") return false;
  // OpenAI Chat Completions
  if (Array.isArray(obj.choices)) {
    for (const c of obj.choices) {
      if (!c || typeof c !== "object") continue;
      const d = c.delta || c.message || c;
      if (d && typeof d === "object") {
        if (typeof d.content === "string" && d.content.trim()) return true;
        if (Array.isArray(d.content) && d.content.length > 0) return true;
        if (typeof d.reasoning_content === "string" && d.reasoning_content.trim()) return true;
        if (typeof d.reasoning === "string" && d.reasoning.trim()) return true;
        if (Array.isArray(d.reasoning) && d.reasoning.length > 0) return true;
        if (Array.isArray(d.tool_calls) && d.tool_calls.length > 0) return true;
        if (d.function_call && typeof d.function_call === "object") return true;
      }
      if (typeof c.text === "string" && c.text.trim()) return true;
    }
  }
  // OpenAI Responses API 事件
  const t = typeof obj.type === "string" ? obj.type : "";
  if (t.startsWith("response.")) {
    if (t.endsWith(".delta")) return true;
    if (t === "response.output_item.added" || t === "response.content_part.added") return true;
    if (t === "response.completed" || t === "response.incomplete") {
      const out = obj.response?.output;
      if (Array.isArray(out) && out.length > 0) return true;
    }
  }
  // Anthropic Messages 事件
  if (t === "content_block_delta") {
    const d = obj.delta;
    if (!d || typeof d !== "object") return true;
    if (typeof d.text === "string") return d.text.length > 0;
    if (typeof d.thinking === "string") return d.thinking.length > 0;
    if (typeof d.partial_json === "string") return d.partial_json.length > 0;
    return true;
  }
  if (t === "content_block_start") {
    const b = obj.content_block;
    if (!b || typeof b !== "object") return true;
    if (b.type === "tool_use" || b.type === "server_tool_use") return true;
    if (typeof b.text === "string") return b.text.trim().length > 0;
    if (typeof b.thinking === "string") return b.thinking.trim().length > 0;
    return false;
  }
  // Gemini streamGenerateContent
  if (Array.isArray(obj.candidates)) {
    for (const c of obj.candidates) {
      const parts = c?.content?.parts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          if (!part || typeof part !== "object") continue;
          if (typeof part.text === "string" && part.text.trim()) return true;
          if (part.functionCall || part.inlineData || part.executableCode) return true;
        }
      }
      if (typeof c?.text === "string" && c.text.trim()) return true;
    }
  }
  if (typeof obj.output_text === "string" && obj.output_text.trim()) return true;
  return false;
}

function isStreamTerminal(obj) {
  if (!obj || typeof obj !== "object") return false;
  const t = typeof obj.type === "string" ? obj.type : "";
  if (t === "response.completed" || t === "response.incomplete" || t === "message_stop") return true;
  if (Array.isArray(obj.choices)) {
    for (const c of obj.choices) {
      if (c && typeof c.finish_reason === "string" && c.finish_reason) return true;
    }
  }
  if (Array.isArray(obj.candidates)) {
    for (const c of obj.candidates) {
      if (c && typeof c.finishReason === "string" && c.finishReason) return true;
    }
  }
  return false;
}

function looksLikeCompletion(obj) {
  if (!obj || typeof obj !== "object") return false;
  if (Array.isArray(obj.choices)) return obj.choices.length > 0;
  if (Array.isArray(obj.candidates)) return obj.candidates.length > 0;
  if (Array.isArray(obj.content)) return true;
  if (Array.isArray(obj.output)) return true;
  if (obj.object === "chat.completion" || obj.object === "response" || obj.type === "message" || obj.type === "response") return true;
  if (typeof obj.output_text === "string") return true;
  return false;
}

function nativeUnsupported(status, text) {
  if (status === 404 && /magpie has no provider/i.test(text)) return true;
  if (status === 403) return /isn't reached with an API key|is not reached with an API key|no provider .*turned on|has no provider .*turned on/i.test(text);
  if (status === 400) return /isn't escaped right|is not escaped right|leg ?2|bad path|invalid path/i.test(text);
  return false;
}

/** 该供应商是否具备走网关原生透传的条件（API Key + 某种协议的 base URL）。 */
export function nativeStreamProvider(provider) {
  const p = provider || {};
  const hasKey = (typeof p.key === "string" && p.key.trim().length > 0) || (Array.isArray(p.keys) && p.keys.length > 0);
  if (!hasKey) return false;
  return Boolean(p.chat || p.responses || p.anthropic || p.gemini);
}

/** 构造流式探测请求规格：baseAPI 指定的协议优先，其次 chat → responses → anthropic → gemini。 */
export function streamProbeSpecs(provider, model, prompt = STREAM_PROBE_PROMPT) {
  const p = provider || {};
  const supported = ["chat", "responses", "anthropic", "gemini"];
  const order = [];
  if (supported.includes(p.baseAPI)) order.push(p.baseAPI);
  for (const proto of supported) if (!order.includes(proto)) order.push(proto);
  const specs = [];
  const baseOf = (proto) => {
    const v = typeof p[proto] === "string" ? p[proto].trim() : "";
    return /^https?:\/\//i.test(v) ? v : "";
  };
  for (const proto of order) {
    const base = baseOf(proto);
    if (!base) continue;
    const bp = urlPathname(base).replace(/^\/+/, "");
    if (proto === "chat") {
      const pathPart = `${bp ? `${bp}/` : ""}chat/completions`;
      specs.push({
        protocol: "chat",
        path: pathPart,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: { model, messages: [{ role: "user", content: prompt }], max_tokens: STREAM_PROBE_MAX_TOKENS, stream: true },
      });
    } else if (proto === "responses") {
      const pathPart = `${bp ? `${bp}/` : ""}responses`;
      specs.push({
        protocol: "responses",
        path: pathPart,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: {
          model,
          input: [{ type: "message", role: "user", content: [{ type: "input_text", text: prompt }] }],
          max_output_tokens: STREAM_PROBE_MAX_TOKENS,
          stream: true,
        },
      });
    } else if (proto === "anthropic") {
      const prefix = bp.endsWith("/v1") ? bp : `${bp ? `${bp}/` : ""}v1`;
      specs.push({
        protocol: "anthropic",
        path: `${prefix}/messages`,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", "anthropic-version": "2023-06-01" },
        body: { model, max_tokens: STREAM_PROBE_MAX_TOKENS, stream: true, messages: [{ role: "user", content: prompt }] },
      });
    } else {
      const prefix = `${bp ? `${bp}/` : ""}models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      specs.push({
        protocol: "gemini",
        path: prefix,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: STREAM_PROBE_MAX_TOKENS },
        },
      });
    }
  }
  return specs;
}

async function streamFetchOnce({ gateway, providerId, model, spec, timeoutMs, signal }) {
  const started = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;
  const onAbort = () => {
    try {
      controller.abort();
    } catch {
      // 忽略
    }
  };
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort();
      } catch {
        // 忽略
      }
    }, timeoutMs);
  }
  const baseResult = () => ({ model, protocol: `${spec.protocol}-stream`, ms: Date.now() - started });
  const cancelled = () => Boolean(signal?.aborted) && !timedOut;
  try {
    if (signal?.aborted && !timedOut) return { ...baseResult(), ok: false, status: 0, error: "cancelled: 运行被取消" };
    const url = `${gateway}/v1/magpie/native/${encodeURIComponent(providerId)}/${spec.path}`;
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: spec.headers,
        body: JSON.stringify(spec.body),
        signal: controller.signal,
        redirect: "manual",
      });
    } catch (error) {
      if (cancelled()) return { ...baseResult(), ok: false, status: 0, error: "cancelled: 运行被取消" };
      if (timedOut) return { ...baseResult(), ok: false, status: 0, error: `no answer in ${Math.round((timeoutMs || 20000) / 1000)}s` };
      return { ...baseResult(), ok: false, status: 0, error: `连接失败：${error?.message ?? error}` };
    }
    if (!res.ok) {
      let text = "";
      try {
        text = await res.text();
      } catch {
        text = "";
      }
      if (cancelled()) return { ...baseResult(), ok: false, status: 0, error: "cancelled: 运行被取消" };
      if (timedOut) return { ...baseResult(), ok: false, status: res.status || 0, error: `no answer in ${Math.round((timeoutMs || 20000) / 1000)}s` };
      if (nativeUnsupported(res.status, text)) {
        return { ...baseResult(), fallbackCli: true, ok: false, status: res.status, error: extractApiError(text, res.status) };
      }
      return { ...baseResult(), ok: false, status: res.status, error: extractApiError(text, res.status) };
    }

    const ctype = String(res.headers.get("content-type") || "").toLowerCase();
    const isStream = ctype.includes("text/event-stream") || ctype.includes("ndjson") || !res.body;
    if (isStream && res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let sawEvent = false;
      let sawTerminal = false;
      let sawOutput = false;
      let streamError = "";
      let done = false;
      const processPayload = (payload, rawLine = "") => {
        const line = rawLine.trim();
        if (line.startsWith("event:")) {
          const ev = line.slice(6).trim();
          if (ev === "error") sawEvent = true;
          return false;
        }
        if (!payload) return false;
        const data = payload.trim();
        if (!data) return false;
        if (data === "[DONE]") {
          sawEvent = true;
          sawTerminal = true;
          return true;
        }
        let obj;
        try {
          obj = JSON.parse(data);
        } catch {
          if (/^event:\s*error/i.test(data)) streamError = "stream error";
          return false;
        }
        sawEvent = true;
        const err = streamEventError(obj);
        if (err) {
          streamError = err;
          return true;
        }
        if (hasStreamOutput(obj)) {
          sawOutput = true;
          return true;
        }
        if (isStreamTerminal(obj)) sawTerminal = true;
        return false;
      };
      try {
        while (!done) {
          const { value, done: eof } = await reader.read();
          if (eof) {
            buffer += decoder.decode();
            if (buffer.trim()) {
              for (const raw of buffer.split(/\r?\n/)) {
                const line = raw.trim();
                if (!line) continue;
                if (line.startsWith("data:")) done = processPayload(line.slice(5).trim(), line);
                else if (line.startsWith("{")) done = processPayload(line, line);
                if (done) break;
              }
            }
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const raw of lines) {
            const line = raw.trim();
            if (!line) continue;
            if (line.startsWith("event:")) {
              sawEvent = true;
              if (/^event:\s*error\b/i.test(line)) {
                // 后面的 data 行会带错误详情；这里先标记。
              }
              continue;
            }
            if (line.startsWith("data:")) {
              done = processPayload(line.slice(5).trim(), line);
            } else if (line.startsWith("{")) {
              done = processPayload(line, line);
            }
            if (done) break;
          }
          if (done) break;
        }
      } catch (error) {
        if (cancelled()) return { ...baseResult(), ok: false, status: 0, error: "cancelled: 运行被取消" };
        if (timedOut) return { ...baseResult(), ok: false, status: res.status || 0, error: `no answer in ${Math.round((timeoutMs || 20000) / 1000)}s` };
        if (!streamError && !sawOutput) streamError = `读取流失败：${error?.message ?? error}`;
      } finally {
        try {
          await reader.cancel();
        } catch {
          // 忽略
        }
      }
      if (streamError) return { ...baseResult(), ok: false, status: res.status, error: streamError };
      if (sawOutput) return { ...baseResult(), ok: true, status: res.status, error: "" };
      if (sawTerminal && sawEvent) return { ...baseResult(), ok: true, status: res.status, error: "" };
      return { ...baseResult(), ok: false, status: res.status, error: "流式响应没有输出就结束了" };
    }

    // 2xx 非流式：按结构判断是不是一个正常完成响应。
    let text = "";
    try {
      text = await res.text();
    } catch (error) {
      if (timedOut) return { ...baseResult(), ok: false, status: res.status, error: `no answer in ${Math.round((timeoutMs || 20000) / 1000)}s` };
      return { ...baseResult(), ok: false, status: res.status, error: `读取响应失败：${error?.message ?? error}` };
    }
    if (!text.trim()) return { ...baseResult(), ok: false, status: res.status, error: "响应为空" };
    try {
      const obj = JSON.parse(text);
      const err = streamEventError(obj) || messageOfError(obj);
      if (err && obj.error != null) return { ...baseResult(), ok: false, status: res.status, error: err };
      if (looksLikeCompletion(obj)) return { ...baseResult(), ok: true, status: res.status, error: "" };
      return { ...baseResult(), ok: false, status: res.status, error: err || "响应里没有模型输出" };
    } catch {
      return { ...baseResult(), ok: true, status: res.status, error: "" };
    }
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

/**
 * 流式小任务探测单个模型。返回 { ok, model, protocol, ms, status, error }，
 * 或 { fallbackCli: true } 表示该供应商不适配网关原生透传、改用 Magpie CLI 检测。
 */
export async function streamProbeModel({ providerId, provider, model, configDir, timeoutMs = 20000, gateway, signal }) {
  const specs = streamProbeSpecs(provider, model);
  if (!specs.length) return { model, protocol: null, ms: 0, status: 0, ok: false, fallbackCli: true, error: "没有可用的 base URL" };
  const gw = (typeof gateway === "string" && gateway.trim() ? gateway.trim() : gatewayBase(configDir)).replace(/\/+$/, "");
  const deadline = Date.now() + Math.max(1000, Number(timeoutMs) || 20000);
  let last = null;
  for (let i = 0; i < specs.length; i++) {
    if (signal?.aborted) return { model, protocol: `${specs[i].protocol}-stream`, ms: 0, status: 0, ok: false, error: "cancelled: 运行被取消" };
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return last || { model, protocol: `${specs[i].protocol}-stream`, ms: Date.now() - (deadline - timeoutMs), status: 0, ok: false, error: `no answer in ${Math.round((timeoutMs || 20000) / 1000)}s` };
    }
    let r;
    try {
      r = await streamFetchOnce({ gateway: gw, providerId, model, spec: specs[i], timeoutMs: remaining, signal });
    } catch (error) {
      r = { model, protocol: `${specs[i].protocol}-stream`, ms: 0, status: 0, ok: false, error: `stream error: ${error?.message ?? error}` };
    }
    if (r.fallbackCli) return { ...r, fallbackCli: true };
    last = r;
    if (!r.ok && (r.status === 404 || r.status === 405) && i < specs.length - 1) continue;
    return r;
  }
  return last || { model, protocol: null, ms: 0, status: 0, ok: false, error: "没有发出探测请求" };
}
/**
 * 运行 magpie CLI。可被取消/超时终止，Windows 下用 taskkill /T 杀整棵进程树。
 */
export function runMagpie(bin, args, opts = {}) {
  const { timeoutMs = 90000, register, unregister, maxBytes = 4 * 1024 * 1024 } = opts;
  return new Promise((resolve) => {
    let child;
    const started = Date.now();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let timer = null;

    const finish = (extra = {}) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (register || unregister) {
        try {
          unregister?.(child);
        } catch {
          // 忽略
        }
      }
      resolve({
        code: typeof extra.code === "number" ? extra.code : null,
        signal: extra.signal ?? null,
        stdout,
        stderr,
        timedOut,
        aborted,
        error: extra.error ?? null,
        durationMs: Date.now() - started,
      });
    };

    const killTree = () => {
      if (!child || child.exitCode !== null || child.killed) return;
      try {
        if (process.platform === "win32" && child.pid) {
          const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
          killer.on("error", () => {
            try {
              child.kill();
            } catch {
              // 忽略
            }
          });
        } else {
          child.kill("SIGKILL");
        }
      } catch {
        // 忽略
      }
    };

    try {
      child = spawn(bin, args, {
        windowsHide: true,
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", CLICOLOR: "0", CLICOLOR_FORCE: "0", MAGPIE_PROVIDER_AUTO_CHILD: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      finish({ code: -1, error });
      return;
    }

    child._killTree = killTree;
    try {
      register?.(child);
    } catch {
      // 忽略
    }

    const append = (which, chunk) => {
      const s = chunk.toString("utf8");
      if (which === "out") stdout += s;
      else stderr += s;
      if (stdout.length + stderr.length > maxBytes) {
        timedOut = false;
        killTree();
      }
    };
    child.stdout?.on("data", (c) => append("out", c));
    child.stderr?.on("data", (c) => append("err", c));
    child.on("error", (error) => finish({ code: -1, error }));
    child.on("close", (code, signal) => finish({ code, signal }));

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        killTree();
      }, timeoutMs);
    }
  });
}
