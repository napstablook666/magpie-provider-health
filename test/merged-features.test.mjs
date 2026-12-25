// 本地合并功能的回归护栏：
// 1) 页面脚本 / 内联脚本 / 资源引用都能通过语法与存在性检查（防止改 HTML/CSS/JS 时漏检）；
// 2) 仅签到的 API 签到不进入手动体检、模型补全目录和自动体检范围；
// 3) 指定模型匹配与全新静态入口（auto.html / auto-icon.svg）保持可用。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _internal } from "../lib/server.mjs";
import { isExcludedProvider, modelCatalog, modelMatchesPattern, targetCandidates } from "../lib/auto-magpie.mjs";
import { Runner } from "../lib/auto-runner.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function checkScript(source, label) {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-check-"));
  try {
    const file = join(dir, "script.mjs");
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
  const scripts = ["index.mjs", "app/app.js", "app/api-url.cjs"];
  for (const name of readdirSync(join(ROOT, "lib"))) {
    if (name.endsWith(".mjs")) scripts.push(join("lib", name));
  }
  for (const rel of scripts) {
    checkScript(readFileSync(join(ROOT, rel), "utf8"), rel);
  }

  for (const htmlRel of ["app/index.html", "app/auto.html"]) {
    const html = readFileSync(join(ROOT, htmlRel), "utf8");
    const helperPosition = html.indexOf('<script src="api-url.cjs"');
    assert.notEqual(helperPosition, -1, `${htmlRel} 必须用经典脚本加载 API helper`);
    assert.equal(/<script\b[^>]*type=["']module["']/.test(html), false, `${htmlRel} 需支持 file: 页面的脚本加载`);
    const consumerPosition = htmlRel === "app/index.html"
      ? html.indexOf('<script src="app.js" defer>')
      : html.indexOf("<script>", helperPosition);
    assert.ok(consumerPosition > helperPosition, `${htmlRel} 必须先加载 API helper，再运行页面脚本`);
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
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
  for (const stat of ["/auto.html", "/auto-icon.svg", "/app.js", "/api-url.cjs", "/style.css"]) {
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

test("供应商移除：插件只隐藏且退出两页补全，普通供应商删除并记入 deleted，写盘前备份", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-remove-"));
  t.mock.method(os, "homedir", () => dir);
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

    assert.deepEqual(_internal.loadProviders(dir), [], "已隐藏的插件供应商不可在下次刷新时重新参与检测");
    writeFileSync(file, JSON.stringify({ providers: { mapped: { name: "Mapped" } } }));
    writeFileSync(join(dir, "plugin-providers.json"), JSON.stringify({
      mapped: { name: "Mapped", models: ["only-mapped", "shared"] },
      visible: { name: "Visible", models: ["shared"] },
    }));
    const cache = join(dir, ".cache", "magpie", "models");
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(cache, "mapped.json"), JSON.stringify({ models: ["cached-only"] }));
    assert.ok(_internal.modelCatalogPayload(dir).models.some((m) => m.id === "cached-only"));
    assert.ok(modelCatalog(dir).some((m) => m.id === "only-mapped"));
    assert.equal(_internal.removeProviderFromConfig(dir, "mapped").mode, "hidden");
    assert.equal(JSON.parse(readFileSync(file, "utf8")).providers.mapped.hidden, true);
    for (const models of [_internal.modelCatalogPayload(dir).models, modelCatalog(dir)]) {
      assert.deepEqual(models, [{ id: "shared", providers: ["Visible"] }], "隐藏项不能从插件或缓存回流，也不能删除其他供应商的同名模型");
    }
    const missing = _internal.removeProviderFromConfig(dir, "missing");
    assert.equal(missing.ok, false);
    assert.equal(missing.status, 404);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("模型勾选通过 CLI setter 保存，并读回校验成功、超时落盘与保存失败", async () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-save-picks-"));
  try {
    const file = join(dir, "providers.json");
    writeFileSync(file, JSON.stringify({ providers: [{ id: "p1", models: ["old"] }] }), "utf8");
    const runner = new Runner({ configDir: dir, options: {}, log: () => {}, nominalPort: null });
    let picks = ["vendor/model-one", "model two", "model-three"];
    let writePicks = true;
    let code = 0;
    runner._cli = async (args, opts) => {
      assert.deepEqual(args, ["provider", "set", "p1", `models=${picks.join(",")}`]);
      assert.equal(opts.timeoutMs, 180000, "真实列表变更会重建路由组，保存需容纳实测约 80 秒的 CLI 执行时间");
      if (writePicks) writeFileSync(file, JSON.stringify({ providers: [{ id: "p1", models: picks }] }), "utf8");
      return { code, stdout: "", stderr: "", timedOut: code !== 0, aborted: false, durationMs: 5 };
    };
    assert.deepEqual(await runner._savePicks("p1", picks), { ok: true, error: "" });
    code = 1;
    assert.deepEqual(await runner._savePicks("p1", picks), { ok: true, error: "" }, "以落盘结果为准，超时但已保存不误报");
    writePicks = false;
    writeFileSync(file, JSON.stringify({ providers: [{ id: "p1", models: ["old"] }] }), "utf8");
    let saved = await runner._savePicks("p1", picks);
    assert.equal(saved.ok, false);
    assert.match(saved.error, /超时/);
    code = 0;
    saved = await runner._savePicks("p1", picks);
    assert.equal(saved.ok, false, "退出成功但没有落盘仍判定保存失败");
    assert.match(saved.error, /保存后校验不一致/);
    picks = [];
    writePicks = true;
    assert.deepEqual(await runner._savePicks("p1", picks), { ok: true, error: "" }, "空选择使用 models=，不能把 none 保存成模型 ID");
    assert.match((await runner._savePicks("p1", ["x,y"])).error, /逗号/);
    const ctx = { cancelled: false };
    const queued = runner._savePicks("p1", ["not-saved"], ctx);
    ctx.cancelled = true;
    assert.match((await queued).error, /取消/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("指定模型追加保留混合格式的旧勾选，无法完整表达或读回时报告失败", async (t) => {
  const configDir = mkdtempSync(join(tmpdir(), "provider-health-mixed-"));
  t.after(() => rmSync(configDir, { recursive: true, force: true }));
  const file = join(configDir, "providers.json");
  const put = (models) => writeFileSync(file, JSON.stringify({ providers: { a: { models } } }));
  put([{ id: "keep" }, "old"]);
  writeFileSync(join(configDir, "plugin-providers.json"), JSON.stringify({ a: { models: [{ model: "new" }] } }));
  const runner = new Runner({ configDir, options: { auto: false, mode: "target", targetModels: ["new"] } });
  runner.load({ dry: true });
  assert.deepEqual(runner.buildPlan()[0].candidates, ["keep", "old", "new"]);
  const calls = [];
  let readback = [{ ID: "keep" }, "old", { model: "new" }];
  runner._cli = async (args) => {
    calls.push(args);
    if (args[1] === "set") put(readback);
    return { code: 0, stdout: "✓ chat 1 ms · new", stderr: "" };
  };
  runner.startRun();
  await runner.runPromise;
  assert.deepEqual(calls, [["provider", "test", "a", "new"], ["provider", "set", "a", "models=keep,old,new"]]);
  const summary = runner.getState().last.providers[0];
  assert.deepEqual(summary.oldPicks, ["keep", "old"]);
  assert.deepEqual(summary.newPicks, ["keep", "old", "new"]);
  assert.equal(summary.changed, true);

  for (const unsafe of [[{}, "old"], [{ id: "keep", weight: 2 }], ["bad,id"], { keep: true }]) {
    put(unsafe);
    runner.startRun();
    await runner.runPromise;
    const failed = runner.getState().last.providers[0];
    assert.equal(failed.status, "save_failed");
    assert.match(failed.error, /无法|不是列表/);
    assert.deepEqual(JSON.parse(readFileSync(file)).providers.a.models, unsafe);
  }
  assert.equal(calls.filter((args) => args[1] === "set").length, 1);
  put(["old"]);
  readback = ["old", "new", {}];
  assert.match((await runner._savePicks("a", ["old", "new"])).error, /无法识别/);
});

test("自动体检与并行补测共享模型并发上限，按运行隔离取消、明细与写锁", async (t) => {
  const configDir = mkdtempSync(join(tmpdir(), "provider-health-pool-"));
  t.after(() => rmSync(configDir, { recursive: true, force: true }));
  const providers = { a: { models: ["a1", "a2"] }, b: { models: ["b1", "b2"] } };
  writeFileSync(join(configDir, "providers.json"), JSON.stringify(providers));
  writeFileSync(join(configDir, "plugin-providers.json"), JSON.stringify(providers));
  const runner = new Runner({ configDir, options: { auto: false, concurrency: 2 } });
  runner.load({ dry: true });
  const starts = [];
  let active = 0;
  let peak = 0;
  runner._cli = async ([, action, id, model]) => {
    assert.equal(action, "test");
    starts.push(`${id}/${model}`);
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return { code: 0, stdout: `✓ chat 1 ms · ${model}`, stderr: "" };
  };
  // 进度快照不可写不应像显式保存设置那样阻止运行。
  mkdirSync(runner.stateFile);
  writeFileSync(runner.backupDir, "阻止创建备份目录");
  const started = runner.startRun();
  assert.equal(started.ok, true);
  assert.equal(started.runId, runner.getState().run.id);
  await runner.runPromise;
  assert.equal(peak, 2);
  assert.deepEqual(starts.slice(0, 2), ["a/a1", "b/b1"]);
  const { last } = runner.getState();
  assert.equal(last.counts.modelsTested, 4);
  assert.equal(last.counts.modelsOk, 4);
  rmSync(runner.stateFile, { recursive: true });

  starts.length = 0;
  peak = 0;
  const a = runner.startFallback("a");
  const doneA = runner.runPromise;
  const b = runner.startFallback("b");
  const doneB = runner.runPromise;
  assert.throws(() => runner.startFallback("a"), /正在补测/);
  assert.throws(() => runner.startRun(), /运行在进行中/);
  assert.equal(runner.getActiveFallbackRuns().length, 2);
  await Promise.all([doneA, doneB]);
  assert.equal(peak, 2);
  assert.deepEqual(starts.slice(0, 2), ["a/a1", "b/b1"]);
  assert.deepEqual(Object.keys(runner.getDetails(a.runId).providers), ["a"]);
  assert.deepEqual(Object.keys(runner.getDetails(b.runId).providers), ["b"]);

  starts.length = 0;
  peak = 0;
  const cancelled = runner.startFallback("a");
  const doneCancelled = runner.runPromise;
  const other = runner.startFallback("b");
  const doneOther = runner.runPromise;
  runner.cancelFallback(cancelled.runId);
  await doneCancelled;
  assert.ok(existsSync(runner.lockFile));
  assert.equal(runner.getActiveFallback(other.runId).cancelRequested, false);
  await doneOther;
  assert.equal(peak, 2, "单个供应商也可并发检测多个模型");
  assert.deepEqual(starts, ["b/b1", "b/b2"]);
  const state = runner.getState();
  const stopped = state.fallbacks.find((r) => r.runId === cancelled.runId);
  assert.equal(stopped.status, "cancelled");
  assert.equal(stopped.counts.modelsUntested, 2);
  assert.equal(stopped.counts.modelsTested, 0);
  assert.equal(state.fallbacks.find((r) => r.runId === other.runId).counts.modelsOk, 2);
  assert.equal(state.last, last);
  assert.equal(state.history.length, 1);
  assert.equal(existsSync(runner.lockFile), false);
  assert.ok(runner.logLines.some((line) => line.includes("备份 providers.json 失败")));
  assert.ok(!runner.logLines.some((line) => line.includes("已备份 providers.json")));
});

test("补测全部模型：可用时只更新该供应商勾选，无可用时保留原勾选且不污染定时记录", async () => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-fallback-"));
  try {
    writeFileSync(
      join(dir, "providers.json"),
      JSON.stringify({
        providers: [
          { id: "p1", name: "P1", models: ["t-fail", "m-timeout", "m-skip"], pickedFrom: ["t-fail", "m-ok", "m-bad", "m-timeout", "m-skip"] },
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
        const lines = args.slice(3).map((m) => {
          if (m === "m-ok") return `  ✓ chat       100 ms · ${m}`;
          if (m === "m-timeout") return `  ✗ chat       ${m} · timeout: no output`;
          if (m === "m-skip") return `  ✗ chat       ${m} · cannot be sent a test request`;
          return `  ✗ chat       ${m} · 400 · model not found`;
        });
        return { code: 1, stdout: lines.join("\n"), stderr: "", timedOut: false, aborted: false, durationMs: 5 };
      }
      if (args[1] === "set") {
        assert.equal(args.length, 4);
        assert.ok(args[3].startsWith("models="));
        const file = join(dir, "providers.json");
        const doc = JSON.parse(readFileSync(file, "utf8"));
        const p = doc.providers.find((x) => x.id === args[2]);
        p.models = args[3].slice("models=".length).split(",");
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

    assert.equal(runner.getState().settings.keepUnknown, false, "自动体检默认只勾选本轮可用模型");
    runner.updateSettings({ keepUnknown: true });
    const started = runner.startFallback("p1");
    assert.equal(started.ok, true);
    assert.equal(started.totalModels, 5);
    await waitIdle();
    let st = runner.getState();
    assert.equal(st.fallbacks.length, 1);
    let record = st.fallbacks[0];
    assert.equal(record.trigger, "fallback");
    assert.equal(record.counts.modelsTotal, 5);
    assert.equal(record.counts.modelsOk, 1);
    assert.equal(record.counts.modelsFailed, 2);
    assert.equal(record.counts.modelsUnknown, 1);
    let summary = record.providers[0];
    assert.equal(summary.changed, true);
    assert.equal(summary.unknown, 1);
    assert.equal(summary.skipped, 1);
    assert.equal(st.settings.keepUnknown, true, "单家补测不改用户保存的自动体检设置");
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
