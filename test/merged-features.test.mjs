// 本地合并功能的回归护栏：
// 1) 页面脚本 / 内联脚本 / 资源引用都能通过语法与存在性检查（防止改 HTML/CSS/JS 时漏检）；
// 2) 仅签到的 API 签到不进入手动体检、模型补全目录和自动体检范围；
// 3) 指定模型匹配与全新静态入口（auto.html / auto-icon.svg）保持可用。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _internal } from "../lib/server.mjs";
import { isExcludedProvider, modelMatchesPattern, targetCandidates } from "../lib/auto-magpie.mjs";
import { Runner } from "../lib/auto-runner.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function checkScript(source, label) {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-check-"));
  try {
    const file = join(dir, "script.js");
    writeFileSync(file, source, "utf8");
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (error) {
    const detail = error.stderr ? String(error.stderr) : String(error.message);
    assert.fail(`${label} 语法检查失败：\n${detail}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("本地合并功能：所有脚本与内联脚本通过 node --check，页面引用的本地资源存在", () => {
  const scripts = ["index.mjs", "app/app.js"];
  for (const name of readdirSync(join(ROOT, "lib"))) {
    if (name.endsWith(".mjs")) scripts.push(join("lib", name));
  }
  for (const rel of scripts) {
    checkScript(readFileSync(join(ROOT, rel), "utf8"), rel);
  }

  for (const htmlRel of ["app/index.html", "app/auto.html"]) {
    const html = readFileSync(join(ROOT, htmlRel), "utf8");
    const inline = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
      .map((m) => m[1])
      .filter((code) => code.trim());
    inline.forEach((code, index) => checkScript(code, `${htmlRel} 内联脚本 #${index + 1}`));

    for (const match of html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
      const ref = match[1].trim();
      if (!ref || /^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith("//") || ref.startsWith("#")) continue;
      const pathOnly = ref.split(/[?#]/)[0];
      if (!pathOnly || pathOnly === "_magpie/bridge.js") continue;
      assert.ok(existsSync(join(ROOT, "app", pathOnly)), `${htmlRel} 引用的资源不存在：${ref}`);
    }
  }

  const serverSource = readFileSync(join(ROOT, "lib/server.mjs"), "utf8");
  for (const stat of ["/auto.html", "/auto-icon.svg", "/app.js", "/style.css"]) {
    assert.ok(serverSource.includes(`"${stat}"`), `静态资源白名单缺少 ${stat}`);
  }
});

test("API 签到（api-checkin）不进入手动体检范围与模型补全目录", () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-scope-"));
  try {
    writeFileSync(
      join(dir, "providers.json"),
      JSON.stringify({
        providers: [
          { id: "api-checkin", name: "", key: "" },
          { id: "by-name", name: "API 签到", models: ["should-not-leak"] },
          { id: "demo", name: "Demo", models: ["demo-model"] },
        ],
      }),
      "utf8",
    );
    writeFileSync(
      join(dir, "plugin-providers.json"),
      JSON.stringify([
        { id: "api-checkin", name: "API 签到", models: [{ id: "checkin-model" }] },
        { id: "demo-plugin", name: "Demo Plugin", models: [{ id: "plugin-model" }] },
      ]),
      "utf8",
    );
    const providers = _internal.loadProviders(dir);
    assert.deepEqual(providers.map((p) => p.id), ["demo"]);

    const catalog = _internal.modelCatalogPayload(dir);
    const ids = catalog.models.map((m) => m.id);
    assert.ok(ids.includes("demo-model"));
    assert.ok(ids.includes("plugin-model"));
    assert.ok(!ids.includes("checkin-model"));
    assert.ok(!ids.includes("should-not-leak"));
    assert.ok(catalog.models.every((m) => !m.providers.some((name) => /签到|checkin/i.test(name))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("自动体检同样跳过 API 签到，并保留指定模型通配匹配", () => {
  assert.equal(isExcludedProvider({ id: "api-checkin" }), true);
  assert.equal(isExcludedProvider({ id: "x", name: "API 签到" }), true);
  assert.equal(isExcludedProvider({ id: "x", name: "api check-in" }), true);
  assert.equal(isExcludedProvider({ id: "demo", name: "Demo" }), false);

  assert.equal(modelMatchesPattern("gpt-6.1-sol", "6.1"), false);
  assert.equal(modelMatchesPattern("gpt-6.1-sol", "*6.1*"), true);
  assert.equal(modelMatchesPattern("gpt-6.1-sol", "GPT-6.1-*"), true);
  assert.equal(modelMatchesPattern("gpt-6.1-sol", "6.1-sol"), false);
  assert.equal(modelMatchesPattern("gpt-6.1-sol", "claude"), false);

  const picked = targetCandidates(["other", "gpt-6.1-sol", "gpt-6.1-sol-fast", "claude"], ["gpt-6.1-sol"]);
  assert.deepEqual(picked, ["gpt-6.1-sol"]);
});

test("自动体检计数守恒：tested/untested/skipped 不丢模型，历史详情按 runId 读取", () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-counts-"));
  try {
    const runner = new Runner({ configDir: dir, options: {}, log: () => {}, nominalPort: null });
    runner.load({ dry: true });
    const summary = { modelsTotal: 6 };
    const candidates = ["a", "b", "c", "d", "e", "f"];
    const results = new Map([
      ["a", { kind: "ok" }],
      ["b", { kind: "fail" }],
      ["c", { kind: "unknown" }],
      ["d", { kind: "skip" }],
    ]);
    runner._applyCounts(summary, candidates, results);
    assert.equal(summary.tested, 4);
    assert.equal(summary.untested, 2);
    assert.equal(summary.ok, 1);
    assert.equal(summary.failed, 1);
    assert.equal(summary.unknown, 1);
    assert.equal(summary.skipped, 1);
    assert.equal(
      summary.ok + summary.failed + summary.unknown + summary.skipped + summary.untested,
      summary.modelsTotal,
      "各类计数之和应等于候选总数",
    );

    const detailsDir = join(dir, "provider-auto-details");
    mkdirSync(detailsDir, { recursive: true });
    writeFileSync(
      join(detailsDir, "run-abc.json"),
      JSON.stringify({ runId: "run-abc", providers: { p: { id: "p", models: [{ id: "m1", kind: "ok" }] } } }),
      "utf8",
    );
    const doc = runner.getDetails("run-abc");
    assert.equal(doc.missing, undefined);
    assert.equal(doc.providers.p.models[0].id, "m1");
    assert.equal(runner.getDetails("../evil").missing, true, "非法 runId 不应越界读取");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("供应商移除：插件类只隐藏、普通供应商删除并记入 deleted、写盘前备份", () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-remove-"));
  try {
    const file = join(dir, "providers.json");
    const original = JSON.stringify(
      {
        providers: [
          { id: "plain", name: "Plain", key: "k", models: ["m"] },
          { id: "plug", name: "Plug" },
        ],
        deleted: [],
        groups: {},
        order: ["plain", "plug"],
      },
      null,
      2,
    );
    writeFileSync(file, original, "utf8");
    writeFileSync(join(dir, "plugin-providers.json"), JSON.stringify([{ id: "plug", models: [{ id: "x" }] }]), "utf8");

    const removed = _internal.removeProviderFromConfig(dir, "plain");
    assert.equal(removed.ok, true);
    assert.equal(removed.mode, "removed");
    assert.ok(existsSync(removed.backup), "写盘前应保存 providers.json 备份");
    assert.equal(readFileSync(removed.backup, "utf8"), original);
    let doc = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(doc.providers.map((p) => p.id), ["plug"]);
    assert.equal(doc.deleted.length, 1);
    assert.equal(doc.deleted[0].id, "plain");
    assert.equal(doc.deleted[0].name, "Plain");

    const hidden = _internal.removeProviderFromConfig(dir, "plug");
    assert.equal(hidden.ok, true);
    assert.equal(hidden.mode, "hidden");
    doc = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(doc.providers.find((p) => p.id === "plug").hidden, true);

    const missing = _internal.removeProviderFromConfig(dir, "missing");
    assert.equal(missing.ok, false);
    assert.equal(missing.status, 404);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("补测全部模型：可用时只更新该供应商勾选，无可用时保留原勾选且不污染定时记录", async () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-fallback-"));
  try {
    writeFileSync(
      join(dir, "providers.json"),
      JSON.stringify({
        providers: [
          { id: "p1", name: "P1", models: ["t-fail"], pickedFrom: ["t-fail", "m-ok", "m-bad"] },
          { id: "p3", name: "P3", models: ["dead"], pickedFrom: ["dead", "dead2"] },
          { id: "p2", name: "P2", models: ["other"], pickedFrom: ["other"] },
        ],
      }),
      "utf8",
    );
    writeFileSync(join(dir, "plugin-providers.json"), "[]", "utf8");
    const runner = new Runner({ configDir: dir, options: { auto: false }, log: () => {}, nominalPort: null });
    runner.load({ dry: true });
    runner._cli = async (args) => {
      if (args[1] === "refresh") {
        return { code: 0, stdout: "✓ 3 models from mock\n", stderr: "", timedOut: false, aborted: false, durationMs: 5 };
      }
      if (args[1] === "test") {
        const lines = args.slice(3).map((m) => (m === "m-ok" ? `  ✓ chat       100 ms · ${m}` : `  ✗ chat       ${m} · 400 · model not found`));
        return { code: 1, stdout: lines.join("\n"), stderr: "", timedOut: false, aborted: false, durationMs: 5 };
      }
      if (args[1] === "models") {
        const file = join(dir, "providers.json");
        const doc = JSON.parse(readFileSync(file, "utf8"));
        const p = doc.providers.find((x) => x.id === args[2]);
        const rest = args.slice(3);
        if (rest[0] === "none") p.models = [];
        else if (rest[0] && rest[0].startsWith("+")) p.models.push(...rest.map((x) => x.slice(1)));
        else p.models = [...rest];
        writeFileSync(file, JSON.stringify(doc, null, 2), "utf8");
        return { code: 0, stdout: "", stderr: "", timedOut: false, aborted: false, durationMs: 5 };
      }
      return { code: 1, stdout: "", stderr: "unexpected", timedOut: false, aborted: false, durationMs: 5 };
    };
    const waitIdle = async () => {
      for (let i = 0; i < 300; i++) {
        if (!runner.running && !runner.getState().run) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error("补测超时");
    };

    const started = runner.startFallback("p1");
    assert.equal(started.ok, true);
    assert.equal(started.totalModels, 3);
    await waitIdle();
    let st = runner.getState();
    assert.equal(st.fallbacks.length, 1);
    let record = st.fallbacks[0];
    assert.equal(record.trigger, "fallback");
    assert.equal(record.counts.modelsTotal, 3);
    assert.equal(record.counts.modelsOk, 1);
    assert.equal(record.counts.modelsFailed, 2);
    assert.equal(record.counts.modelsUnknown, 0);
    let summary = record.providers[0];
    assert.equal(summary.changed, true);
    assert.deepEqual(summary.newPicks, ["m-ok"]);
    assert.equal(st.history.length, 0, "补测不应写入定时体检历史");
    assert.equal(st.settings.nextRunAt, null, "补测不应改动下次定时运行时间");
    let doc = JSON.parse(readFileSync(join(dir, "providers.json"), "utf8"));
    assert.deepEqual(doc.providers.find((p) => p.id === "p1").models, ["m-ok"]);
    assert.deepEqual(doc.providers.find((p) => p.id === "p2").models, ["other"]);
    const details = runner.getDetails(started.runId);
    assert.equal(details.providers.p1.models.find((m) => m.id === "m-ok").kind, "ok");

    const second = runner.startFallback("p3");
    assert.equal(second.ok, true);
    await waitIdle();
    st = runner.getState();
    record = st.fallbacks[0];
    summary = record.providers[0];
    assert.equal(summary.status, "no_valid");
    assert.equal(summary.changed, false);
    assert.deepEqual(summary.newPicks, ["dead"]);
    doc = JSON.parse(readFileSync(join(dir, "providers.json"), "utf8"));
    assert.deepEqual(doc.providers.find((p) => p.id === "p3").models, ["dead"]);
    assert.equal(st.history.length, 0);
    assert.throws(() => runner.startFallback("missing"), /不存在/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test("批量清理已确认失效模型：保留其他勾选并创建可回滚备份", () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-model-remove-"));
  try {
    const file = join(dir, "providers.json");
    writeFileSync(file, JSON.stringify({
      providers: [
        { id: "p1", name: "Provider One", models: ["bad-model", "keep-model", { id: "object-model" }] },
        { id: "p2", name: "Provider Two", models: ["other-model"] },
      ],
    }, null, 2), "utf8");
    const out = _internal.removeModelsFromConfig(dir, [
      { providerId: "p1", modelId: "bad-model" },
      { providerId: "p1", modelId: "object-model" },
      { providerId: "p1", modelId: "bad-model" },
      { providerId: "missing", modelId: "ghost" },
    ], true);
    assert.equal(out.ok, true);
    assert.equal(out.removed.length, 2);
    assert.equal(out.skipped.length, 1);
    assert.ok(existsSync(out.backup));
    const doc = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(doc.providers[0].models, ["keep-model"]);
    assert.deepEqual(doc.providers[1].models, ["other-model"]);
    assert.deepEqual(JSON.parse(readFileSync(out.backup, "utf8")).providers[0].models, ["bad-model", "keep-model", { id: "object-model" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("批量清理未确认或无匹配模型：拒绝危险请求且不改动配置", () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-model-remove-guard-"));
  try {
    const file = join(dir, "providers.json");
    const original = { providers: [{ id: "p1", models: ["keep-model"] }] };
    writeFileSync(file, JSON.stringify(original), "utf8");
    const denied = _internal.removeModelsFromConfig(dir, [{ providerId: "p1", modelId: "keep-model" }], false);
    assert.equal(denied.ok, false);
    assert.equal(denied.error, "confirmation_required");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), original);
    const unmatched = _internal.removeModelsFromConfig(dir, [{ providerId: "p1", modelId: "missing-model" }], true);
    assert.equal(unmatched.ok, true);
    assert.deepEqual(unmatched.removed, []);
    assert.equal(unmatched.skipped[0].reason, "model_not_picked");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
