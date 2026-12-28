import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isExcludedProvider, pickModelId, providerEntries } from "./auto-magpie.mjs";

const stale = "检测或配置已变化，请重新打开更新路由组。";
const valid = (s) => typeof s === "string" && s.trim() === s && !!s;
const digest = (text) => createHash("sha256").update(text).digest("hex");

export class RouteError extends Error {
  constructor(message, statusCode = 409) {
    super(message);
    this.statusCode = statusCode;
  }
}

function tierOf(text) {
  const words = text.normalize("NFKC").toLowerCase().split(/[^a-z]+/);
  return words.filter((word) => /^(flash|pro|lite|mini|max|plus|turbo|haiku|sonnet|opus|nano|ultra)$/.test(word)).join("-");
}

// 仅上游 ID 取路径末段。组显示名里的斜杠也可能是档位分隔符，如「DeepSeek 4.1 / Pro」。
function series(text) {
  const name = text.normalize("NFKC").toLowerCase().replace(/^auto-/, "");
  const match = name.match(/([a-z][a-z\s_-]*?)\s*[-_.]?v?(\d+(?:[._ -]\d+)*)/);
  if (!match) return null;
  const [, brand, version] = match;
  const family = brand.replace(/[\s_-]/g, "").replace(/^(?:deepseek|ds)$/, "deepseek");
  const suffix = name.slice(match.index + match[0].length);
  return { family, version: version.replace(/[ _-]/g, "."), tier: tierOf(suffix) };
}

const key = (s) => s.toLowerCase().replace(/v(?=\d)/g, "").replace(/[\s._:/-]/g, "");

export function rankGroups(groups, tested) {
  const models = tested.map((id) => id.split("/").at(-1));
  const names = new Set(models.map(key));
  const pairs = new Set(tested);
  const families = models.map(series).filter(Boolean);
  const seed = families.find((f) => f.tier) || families[0];
  const conflicts = (f) => seed && (f.family !== seed.family || f.version !== seed.version ||
    f.tier !== seed.tier);
  const mixed = families.some(conflicts) || (!seed && names.size > 1);
  const ranked = groups.map((group) => {
    const { id, members } = group;
    const name = valid(group.name) ? group.name : id;
    const aliases = [group.alias, ...Array.isArray(group.aliases) ? group.aliases : []].filter(valid);
    const labels = [name, id, ...aliases];
    const hits = new Set(members.filter((m) => pairs.has(m))).size;
    const parsed = labels.map(series);
    const identities = parsed.filter(Boolean);
    const otherTier = seed?.tier && labels.some((label, i) => {
      if (parsed[i]) return false;
      const tier = tierOf(label);
      return tier && tier !== seed.tier;
    });
    const clash = otherTier || identities.some((f) => f.family === seed?.family && conflicts(f)) ||
      (seed && identities.length && identities.every(conflicts));
    const same = seed && identities.some((f) => !conflicts(f));
    const exact = labels.some((s) => names.has(key(s)));
    const byMember = members.some((m) => !m.startsWith("group/") && names.has(key(m.split("/").at(-1))));
    const reason = [same || exact ? "组名或别名匹配" : "", hits ? `已有 ${hits} 个相同成员` : byMember ? "已有同名模型" : ""].filter(Boolean).join("，");
    const score = mixed || clash ? 0 : (same || exact ? 4 : 0) + (hits ? 2 + hits / pairs.size : byMember ? 1 : 0);
    return { id, name, aliases, routing: valid(group.routing) ? group.routing : "smart", score, reason };
  }).sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const recommended = best?.score > 1 && best.score !== ranked[1]?.score ? best.id : null;
  return { groups: ranked, recommended };
}

function editableGroups(doc) {
  if (doc.groups === undefined) return [];
  if (!Array.isArray(doc.groups)) throw new RouteError("无法识别路由组配置。请在 Magpie 中检查。");
  const seen = new Set(), duplicate = new Set();
  for (const group of doc.groups) {
    if (seen.has(group?.id)) duplicate.add(group?.id);
    seen.add(group?.id);
  }
  return doc.groups.filter((g) => valid(g?.id) && !g.hidden && !duplicate.has(g.id) &&
    Array.isArray(g.members) && g.members.every(valid));
}

function exclusion(provider, model, visible, off) {
  if (!provider || isExcludedProvider(provider)) return "供应商已移除或隐藏";
  if (provider.off || provider.disabled || provider.enabled === false) return "供应商已禁用";
  if (off) return "组内已禁用";
  if (provider.noModels) return "供应商未启用模型";
  const picks = provider.models;
  if (picks != null && picks !== "all") {
    if (!Array.isArray(picks) || picks.some((m) => !pickModelId(m))) throw new RouteError("无法识别模型勾选配置，请在 Magpie 中核对。");
    const pick = picks.find((m) => pickModelId(m) === model);
    if (!pick) return "模型已取消勾选";
    if (pick.off || pick.hidden || pick.disabled || pick.enabled === false) return "模型已停用";
  }
  if (!visible.has(model)) return "网关已不可见";
  return "";
}

// 只在内存保留上游配置指纹，允许检测后管理开关与勾选，不把凭据带入结果或历史。
function providerIdentity({ id, name, models, noModels, off, hidden, ...upstream }) {
  return digest(JSON.stringify(upstream));
}

function eligibleModels(doc, results, modelsBy, identities, off = new Set()) {
  const providers = new Map();
  const entries = providerEntries(doc);
  if (Object.hasOwn(doc, "providers") && (!doc.providers || typeof doc.providers !== "object" ||
      entries.length !== Object.keys(doc.providers).length)) throw new RouteError("供应商配置不完整，请先检查 providers.json。");
  for (const { id, item } of entries) {
    if (providers.has(id)) throw new RouteError("供应商标识重复，请在 Magpie 中核对。");
    providers.set(id, { ...item, id });
  }
  const candidates = new Set(), excluded = [], seen = new Set();
  const display = new Map();
  for (const row of results) {
    const provider = providers.get(row.id);
    display.set(row.id, provider?.name || row.name);
    const changed = provider && identities && identities.get(row.id) !== providerIdentity(provider);
    const visible = new Set(modelsBy.get(row.id)?.map((m) => m.model));
    for (const m of row.models || []) {
      if (m.status !== "ok" || !m.attempts?.some((a) => a.status === "ok")) continue;
      const id = `${row.id}/${m.model}`;
      if (!valid(row.id) || row.id.includes("/") || !valid(m.model) || /[*#\x00-\x1f]|^(?:re|free):/.test(id)) {
        throw new RouteError("通过项中有无法安全表示为单个路由成员的 ID。");
      }
      if (seen.has(id)) continue;
      seen.add(id);
      const reason = exclusion(provider, m.model, visible, off.has(id)) || (changed ? "供应商配置已变化，需重新检测" : "");
      if (reason) excluded.push({ id, reason });
      else candidates.add(id);
    }
  }
  return { candidates, excluded, display, providers };
}

export function memberChanges(doc, group, results, modelsBy, identities) {
  if (group.off != null && (!Array.isArray(group.off) || !group.off.every(valid))) throw new RouteError("无法识别组内禁用设置。");
  const { candidates, excluded, display, providers } = eligibleModels(doc, results, modelsBy, identities, new Set(group.off));
  const describe = (id) => {
    const pid = id.split("/", 1)[0];
    const name = display.get(pid) || providers.get(pid)?.name;
    return { id, name: valid(name) ? name : "" };
  };
  const kept = [], removed = [];
  for (const id of group.members) (candidates.delete(id) ? kept : removed).push(id);
  const added = [...candidates];
  const members = [...kept, ...added];
  let blocked = "";
  if (!members.length) blocked = "本轮没有仍可用的通过项，不能清空路由组。";
  else if (!added.length && !removed.length) blocked = "成员已一致，无需更新。";
  else if ((group.routing === "manual" || group.pick) && !members.includes(group.pick)) blocked = "将移除手动指定的模型，请先在 Magpie 中调整路由。";
  else if (group.review && !members.includes(group.review)) blocked = "将移除审核模型，请先在 Magpie 中调整路由。";
  return { members, blocked, kept: kept.map(describe), added: added.map(describe), removed: removed.map(describe), excluded };
}

// 仅替换字符串数组，保留其他字段的格式、数值精度和转义。候选位置必须通过整份文档比对。
function replaceMembers(raw, doc, group, members) {
  const before = group.members;
  group.members = members;
  for (const match of raw.matchAll(/"members"\s*:\s*(\[(?:\s|,|"(?:[^"\\]|\\.)*")*\])/g)) {
    const array = match[1];
    if (!isDeepStrictEqual(JSON.parse(array), before)) continue;
    const end = match.index + match[0].length;
    const next = raw.slice(0, end - array.length) + JSON.stringify(members) + raw.slice(end);
    if (isDeepStrictEqual(JSON.parse(next), doc)) return next;
  }
  throw new RouteError("不能无损更新路由组，请在 Magpie 中核对。");
}

function save(io, dir, file, raw, next) {
  const backups = join(dir, "provider-health-backups");
  const filename = `providers-route-${randomUUID()}.json`;
  const tmp = file + `.${randomUUID()}.tmp`;
  const options = { flag: "wx", mode: 0o600 };
  try {
    io.mkdirSync(backups, { recursive: true });
    io.writeFileSync(join(backups, filename), raw, options);
  } catch {
    throw new RouteError("备份失败，未修改路由组。", 500);
  }
  try {
    io.writeFileSync(tmp, next, options);
    if (io.readFileSync(file, "utf8") !== raw) throw new RouteError(stale);
    io.renameSync(tmp, file);
  } catch (error) {
    try { io.unlinkSync(tmp); } catch { /* 临时文件可能未创建 */ }
    if (error instanceof RouteError) throw error;
    throw new RouteError("写入失败，请检查 providers.json。", 500);
  }
  try {
    if (io.readFileSync(file, "utf8") === next) return;
  } catch { /* 替换已完成，不能盲目回滚并发改动 */ }
  throw new RouteError(`已写入但核验失败，请检查 Magpie，勿重复提交。备份：provider-health-backups/${filename}`, 500);
}

export function createRouteGroups({ dir, state, busy, loadModels, io = fs }) {
  const file = join(dir, "providers.json");
  const tickets = new Map();
  function check(runId) {
    if (busy() || state.running) throw new RouteError("正在检测或补测，请结束后重试。");
    if (!runId || runId !== state.runId || !state.finishedAt || state.error || state.modelDone !== state.modelTotal) throw new RouteError(stale);
  }
  function read() {
    try {
      const raw = io.readFileSync(file, "utf8");
      const doc = JSON.parse(raw);
      if (!doc || typeof doc !== "object" || raw.includes("\ufffd")) throw new Error();
      return { raw, doc };
    } catch {
      throw new RouteError("读取 providers.json 失败，请检查文件。", 500);
    }
  }
  let identities;
  function capture(entries) {
    tickets.clear();
    identities = new Map(entries.map(({ id, item }) => [id, providerIdentity(item)]));
  }
  async function snapshot(runId, expectedVersion) {
    check(runId);
    const { raw, doc } = read();
    const version = digest(raw);
    if (expectedVersion && expectedVersion !== version) throw new RouteError(stale);
    let models;
    try { models = await loadModels(); }
    catch { throw new RouteError("无法核实网关模型列表，未修改路由组。", 502); }
    check(runId);
    if (read().raw !== raw) throw new RouteError(stale);
    return { raw, doc, version, models };
  }
  async function list(runId) {
    const { doc, models } = await snapshot(runId);
    const { candidates } = eligibleModels(doc, state.results, models, identities);
    return rankGroups(editableGroups(doc), [...candidates]);
  }
  async function update({ runId, groupId, ticket, confirmed }, apply) {
    const saved = tickets.get(ticket);
    if (apply) {
      tickets.delete(ticket);
      if (confirmed !== true) throw new RouteError("请先明确确认覆盖成员。", 400);
      if (!saved || saved.runId !== runId || saved.groupId !== groupId) throw new RouteError(stale);
    }
    const { raw, doc, version, models } = await snapshot(runId, apply ? saved.version : null);
    const group = editableGroups(doc).find((g) => g.id === groupId);
    if (!group) throw new RouteError(stale);
    const changes = memberChanges(doc, group, state.results, models, identities);
    const fingerprint = digest(JSON.stringify(changes));
    if (apply) {
      if (changes.blocked || saved.expires <= Date.now() || saved.fingerprint !== fingerprint) throw new RouteError(stale);
      const next = replaceMembers(raw, doc, group, changes.members);
      save(io, dir, file, raw, next);
      return { verified: true, groupId, count: changes.members.length };
    }
    const token = changes.blocked ? null : randomUUID();
    if (token) {
      if (tickets.size >= 32) tickets.delete(tickets.keys().next().value);
      tickets.set(token, { runId, groupId, version, fingerprint, expires: Date.now() + 300000 });
    }
    return { groupId, name: valid(group.name) ? group.name : groupId, routing: valid(group.routing) ? group.routing : "smart", ...changes, ticket: token };
  }
  return { capture, list, update };
}
