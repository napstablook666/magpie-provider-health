// 本地合并功能的回归护栏：
// 1) 页面脚本 / 内联脚本 / 资源引用都能通过语法与存在性检查（防止改 HTML/CSS/JS 时漏检）；
// 2) 仅签到的 API 签到不进入手动体检、模型补全目录和自动体检范围；
// 3) 指定模型匹配与全新静态入口（auto.html / auto-icon.svg）保持可用。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _internal, startService } from "../lib/server.mjs";
import { isExcludedProvider, modelCatalog, modelMatchesPattern, modelsCacheDir, targetCandidates } from "../lib/auto-magpie.mjs";
import { Runner } from "../lib/auto-runner.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TargetSelection = new Function(`${readFileSync(join(ROOT, "app/target-picker.js"), "utf8")}\nreturn TargetSelection;`)();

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

test("本地合并功能：所有脚本与内联脚本通过 node --check，页面引用的本地资源存在", async (t) => {
  const scripts = ["index.mjs", "app/app.js", "app/api-url.cjs", "app/target-picker.js"];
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

  const dir = mkdtempSync(join(tmpdir(), "health-static-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const service = await startService({ port: 0, configDir: dir });
  t.after(() => service.close());
  const serverSource = readFileSync(join(ROOT, "lib/server.mjs"), "utf8");
  for (const stat of ["/auto.html", "/auto.css", "/auto-icon.svg", "/app.js", "/api-url.cjs", "/target-picker.js", "/style.css"]) {
    assert.ok(serverSource.includes(`"${stat}"`), `静态资源白名单缺少 ${stat}`);
    if (stat.endsWith(".css")) {
      const response = await fetch(new URL(stat, service.url));
      assert.equal(response.status, 200, stat);
      assert.match(response.headers.get("content-type") || "", /^text\/css\b/i, stat);
      assert.equal(await response.text(), readFileSync(join(ROOT, "app", stat), "utf8"), stat);
    }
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
    if (["set", "models"].includes(args[1])) put(readback);
    return { code: 0, stdout: "✓ chat 1 ms · new", stderr: "" };
  };
  runner.startRun();
  await runner.runPromise;
  assert.deepEqual(calls, [["provider", "test", "a", "new"], ["provider", "models", "a", "+new"]]);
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
  assert.equal(calls.filter((args) => args[1] === "models").length, 1);
  put(["old"]);
  readback = ["old", "new", {}];
  assert.match((await runner._savePicks("a", ["old", "new"])).error, /无法识别/);
});

test("补测控制：暂停、停止按任务隔离，自定义精确选模仅追加通过项", { timeout: 10000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-control-"));
  const file = join(dir, "providers.json");
  const providers = [
    { id: "a", models: ["old"], pickedFrom: ["old", "next"] },
    { id: "b", models: ["keep", "removed"], pickedFrom: ["keep", "removed", "m*", "m1", "m2"] },
  ];
  writeFileSync(file, JSON.stringify({ providers }));
  writeFileSync(join(dir, "provider-auto-state.json"), JSON.stringify({ settings: { auto: false, concurrency: 1 } }));
  const calls = [];
  let notifyFirst, release;
  const first = new Promise((resolve) => { notifyFirst = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  t.mock.method(Runner.prototype, "_cli", async ([, op, id, model]) => {
    if (op === "test") {
      calls.push([id, model]);
      if (id === "a") {
        notifyFirst();
        await gate;
      }
      if (id === "b") {
        // 同时取消旧项与勾选新项，不能取旧快照和新配置的并集。
        providers[1].models = ["keep", "extra"];
        writeFileSync(file, JSON.stringify({ providers }));
      }
      return { code: 0, stdout: `  ✓ chat       100 ms · ${model}`, stderr: "" };
    }
    if (op === "models") {
      assert.equal(model, "+m*");
      providers.find((p) => p.id === id).models.push(model.slice(1));
      writeFileSync(file, JSON.stringify({ providers }));
    }
    return { code: 0, stdout: "", stderr: "" };
  });
  const svc = await startService({ configDir: dir, port: 0, log: () => {} });
  t.after(async () => {
    release();
    await svc.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const request = async (payload, status = 200) => {
    const get = typeof payload === "string";
    const res = await fetch(svc.url + "api/provider/fallback" + (get ? payload : ""), get ? {} : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  };
  const done = async (runId) => {
    for (let i = 0; i < 200; i++) {
      const state = await request("?runId=" + runId);
      if (!state.running) return state;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail("补测未收尾");
  };
  assert.deepEqual((await request("?providerId=b")).models, providers[1].pickedFrom);
  await request({ id: "b", models: [] }, 400);
  await request({ id: "b", models: ["old"] }, 400);
  const { runId } = await request({ id: "a" }, 202);
  await first;
  assert.equal((await request({ runId, action: "pause" })).paused, true);
  release();
  const b = await request({ id: "b", models: ["m*", "m*"] }, 202);
  const result = await done(b.runId);
  assert.equal(result.summary.status, "ok");
  assert.deepEqual(result.summary.newPicks, ["keep", "extra", "m*"]);
  assert.deepEqual(providers[1].models, result.summary.newPicks);
  assert.deepEqual(JSON.parse(readFileSync(file)).providers[1].models, result.summary.newPicks);
  assert.deepEqual(calls, [["a", "old"], ["b", "m*"]]);
  assert.equal((await request("")).active[0].paused, true);
  const paused = await request("?runId=" + runId);
  assert.equal(paused.summary.tested, 1);
  assert.equal(paused.summary.untested, 1);
  assert.deepEqual(paused.models.map((m) => m.id), ["old"]);
  assert.equal((await request({ runId, action: "cancel" })).cancelRequested, true);
  const stopped = await done(runId);
  assert.equal(stopped.status, "cancelled");
  assert.equal(stopped.summary.tested, 1);
  assert.equal(stopped.summary.untested, 1);
  assert.deepEqual(providers[0].models, ["old"]);
  assert.equal(calls.length, 2);
  await request({ runId, action: "resume" }, 404);
});

test("暂停最后一次请求后继续才保存；目录刷新后无匹配不改配置", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "provider-health-confirm-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "providers.json");
  const provider = { id: "p", models: ["keep"], pickedFrom: ["keep", "new"] };
  const save = () => writeFileSync(file, JSON.stringify({ providers: [provider] }));
  save();
  const runner = new Runner({ configDir: dir, options: { auto: false }, log: () => {}, nominalPort: null });
  runner.load({ dry: true });
  const writes = [];
  runner._appendPicks = async (_, additions) => {
    assert.throws(() => runner.controlFallback(runId, "pause"), { statusCode: 409 });
    writes.push(additions);
    return { ok: true, changed: true, picks: [...provider.models, ...additions] };
  };
  runner._cli = async ([, op]) => {
    if (op === "test") {
      runner.controlFallback(runner.getActiveFallbackRuns()[0].id, "pause");
      return { code: 0, stdout: "  ✓ chat       100 ms · new", stderr: "" };
    }
    return { code: 0, stdout: "", stderr: "" };
  };
  const { runId } = runner.startFallback("p", { models: ["new"] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, []);
  assert.equal(runner.getActiveFallback(runId).paused, true);
  runner.controlFallback(runId, "resume");
  await runner.runPromise;
  assert.deepEqual(writes, [["new"]]);
  runner._cli = async () => {
    provider.pickedFrom = ["keep"];
    save();
    return { code: 0, stdout: "", stderr: "" };
  };
  runner.startFallback("p", { models: ["new"] });
  await runner.runPromise;
  assert.equal(runner.getState().fallbacks[0].providers[0].status, "no_match");
  assert.equal(writes.length, 1);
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

const flash = "deepseek-v4.1-flash";
const mixed = "DeepSeek-V4.1-Flash";
const sample = [
  { id: "cloud", name: "云舟", models: [flash, `${flash}-500K`, "deepseek-v4.2-flash"] },
  { id: "north", name: "北辰", models: [mixed, `${mixed}-1017`, "deepseek-v4.1-pro"] },
  { id: "orbit", name: "星河", models: [flash, `${flash}-fast`, `${flash}:free`, "deepseek-v4.10-flash"] },
];
const pair = (providerId, modelId) => ({ providerId, modelId });
const five = [pair("cloud", flash), pair("cloud", `${flash}-500K`), pair("north", mixed), pair("north", `${mixed}-1017`), pair("orbit", flash)];

test("跨供应商选模：搜索归组不勾选，批选、排除和窄筛选保留原始 ID", () => {
  const draft = new TargetSelection();
  const search = (query) => draft.view(sample, { query, providers: [] });
  for (const query of ["deepseek-4.1-flash", "DEEPSEEK_V4_1_FLASH", "deepseek 4.1 flash"]) {
    const result = search(query);
    assert.equal(result.groups.length, 1);
    assert.equal(result.visible.length, 7);
    assert.equal(draft.pairs().length, 0);
  }
  assert.equal(search("deepseek").groups.length, 4);
  draft.set(search("deepseek-4.1-flash").groups[0].rows, true);
  draft.set(search("-fast").visible, false);
  draft.set(search(":free").visible, false);
  assert.deepEqual(search("不存在").visible, []);
  assert.deepEqual(draft.pairs(), five);
  draft.set(search(":free").visible, true);
  assert.deepEqual(draft.pairs(), [...five, pair("orbit", `${flash}:free`)]);
  draft.set([pair("orbit", flash)], false);
  assert.deepEqual(draft.pairs()[0], pair("cloud", flash));
});

function isolatedAuto(t, providers) {
  const dir = mkdtempSync(join(tmpdir(), "health-target-"));
  const oldCache = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = dir;
  t.after(() => {
    if (oldCache === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = oldCache;
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(modelsCacheDir(), { recursive: true });
  const save = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data));
  const live = (id, models) => writeFileSync(join(modelsCacheDir(), `${id}.json`), JSON.stringify({ models }));
  save("providers.json", { providers });
  function open() {
    const runner = new Runner({ configDir: dir, options: { auto: false }, log: () => {}, nominalPort: null });
    runner.load({ dry: true });
    runner._cli = async () => { throw new Error("禁止调用真实 CLI"); };
    return runner;
  }
  return { dir, open, save, live };
}

test("固定清单：同名供应商超过八家、插件和停用筛选不串项，斜杠 ID 精确派发", async (t) => {
  const id = `org/${mixed}`;
  const providers = Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, name: "同名", off: i === 10 }));
  const { open, save } = isolatedAuto(t, [...providers, { id: "api-checkin" }]);
  save("providers.json", Object.fromEntries([...providers, { id: "api-checkin" }].map(({ id, off }) => [id, { off }])));
  save("plugin-providers.json", Object.fromEntries(providers.map((p) => [p.id, { name: p.name, models: [{ ID: id }, id.toLowerCase()] }])));
  const runner = open();
  const catalog = runner.getTargetCatalog();
  assert.equal(catalog.length, 11);
  assert.ok(catalog.every((p) => p.name === "同名"));
  const draft = new TargetSelection();
  assert.equal(draft.view(catalog, { query: "org", providers: [] }).visible.length, 20);
  const rows = draft.view(catalog, { query: "org", providers: ["p10"], includeOff: true }).visible;
  draft.set([rows[0]], true);
  runner.updateSettings({ mode: "target", targetPairs: draft.pairs(), targetAddPicks: false });
  assert.equal(runner.getScope().models, 0);
  runner.updateSettings({ includeOff: true, providers: ["p10"] });
  const calls = [];
  runner._cli = async (args) => {
    calls.push(args);
    return { code: 0, stdout: `  ✓ chat       100 ms · ${id}`, stderr: "" };
  };
  runner.startRun();
  await runner.runPromise;
  assert.deepEqual(calls, [["provider", "test", "p10", id]]);
});

test("指定模型运行按钮：按已保存目标放行零命中刷新，空清单或未保存时禁用", () => {
  const html = readFileSync(join(ROOT, "app/auto.html"), "utf8");
  const controls = html.match(/function renderControls\(\) \{[\s\S]*?\n  \}/)[0];
  const render = new Function("$", "payload", "dirty", `
    const saving = false, leader = () => true, currentRun = () => null, currentLast = () => null;
    const applyLeader = () => {}, renderScope = () => {}, picker = { pairs: () => [{}] };
    ${controls}
    renderControls();
  `);
  const fields = { mode: { value: "target" } };
  const scope = { mode: "target", providers: 1, matchedProviders: 0, targetPairCount: 1 };
  const draw = (dirty = false) => render((id) => fields[id] ??= {}, { scope }, dirty);
  draw();
  assert.equal(fields.runBtn.disabled, false);
  assert.match(fields.runNote.textContent, /先刷新目录/);
  draw(true);
  assert.equal(fields.runBtn.disabled, true);
  scope.targetPairCount = 0;
  draw();
  assert.equal(fields.runBtn.disabled, true);
  scope.targetPairCount = null;
  scope.targetModels = ["legacy*"];
  draw();
  assert.equal(fields.runBtn.disabled, false);
});

test("保存、重开、刷新再派发：本机网关只收到仍在目录中的精确配对，立即和定时一致", async (t) => {
  const providers = sample.map(({ id, name }) => ({ id, name, key: "mock", chat: "https://mock.invalid/v1", models: [flash, "old"] }));
  const { open, live, save } = isolatedAuto(t, providers);
  const received = [];
  const gateway = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { model } = JSON.parse(body);
    received.push(pair(decodeURIComponent(req.url.split("/")[4]), model));
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
  });
  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  t.after(() => { gateway.close(); gateway.closeAllConnections(); });
  save("gateway.json", { addr: `127.0.0.1:${gateway.address().port}` });
  for (const p of sample) live(p.id, p.models);
  const initial = open();
  initial.updateSettings({ mode: "target", targetPairs: [...five, five[0]], targetAddPicks: false });
  const runner = open();
  assert.deepEqual(runner.getState().settings.targetPairs, five);
  assert.equal(runner.getScope().models, 5);
  let remove = false;
  const commands = [];
  runner._cli = async ([, cmd, id]) => {
    commands.push([cmd, id]);
    if (id === "cloud") live(id, sample[0].models);
    if (id === "north") live(id, [...sample[1].models, `${mixed}-turbo`, flash]);
    if (id === "orbit" && remove) live(id, [mixed, `${flash}-fast`]);
    return { code: 0, stdout: "", stderr: "" };
  };
  async function run(trigger, expected) {
    runner.startRun(trigger);
    await runner.runPromise;
    const sorted = (pairs) => pairs.map((entry) => JSON.stringify(entry)).sort();
    assert.deepEqual(sorted(received.splice(0)), sorted(expected));
    assert.equal(runner.getState().last.counts.modelsOk, expected.length);
    assert.ok(commands.every(([cmd]) => cmd === "refresh"));
  }
  await run("manual", five);
  remove = true;
  await run("schedule", five.slice(0, 4));
  assert.deepEqual(runner.getState().last.providers.find((p) => p.id === "orbit").unmatchedModels, [flash]);
  assert.deepEqual(open().getState().settings.targetPairs, five);
  live("orbit", [flash]);
  runner.updateSettings({ targetPairs: [five[0]] });
  live("cloud", [`${flash}-turbo`]);
  const scope = runner.getScope();
  assert.equal(scope.providers, 1);
  assert.equal(scope.matchedProviders, 0);
  assert.equal(scope.targetPairCount, 1);
  commands.length = 0;
  await run("manual", [five[0]]);
  assert.deepEqual(commands, [["refresh", "cloud"]]);
});

test("旧全量、精确和通配设置保持原义，显式转换后不并集；写入失败仍用上次保存值", (t) => {
  const { dir, open, save, live } = isolatedAuto(t, [{ id: "p", models: [flash] }]);
  live("p", [flash, mixed, `${flash}-fast`, "other"]);
  for (const [mode, rule, count] of [["all", flash, 4], ["target", flash, 2], ["target", `${flash}*`, 3]]) {
    const original = { settings: { mode, auto: false, targetModels: [rule] } };
    save("provider-auto-state.json", original);
    const loaded = open();
    assert.equal(loaded.getScope().models, count);
    assert.deepEqual(JSON.parse(readFileSync(loaded.stateFile, "utf8")), original);
  }
  const runner = open();
  const saved = runner.updateSettings({ targetPairs: [pair("p", mixed)] });
  assert.deepEqual(saved.targetModels, []);
  assert.deepEqual(open().buildPlan()[0].candidates, [mixed]);
  runner.stateFile = join(dir, "missing", "state.json");
  assert.throws(() => runner.updateSettings({ targetPairs: [] }));
  assert.deepEqual(runner.getState().settings, saved);
  assert.deepEqual(open().getState().settings, saved);
  const empty = open();
  empty.updateSettings({ targetPairs: [], targetModels: ["*"] });
  assert.equal(empty.getScope().models, 0);
  assert.throws(() => empty.startRun(), /至少一项/);
});

test("固定清单：未命中、刷新失败、取消、限流、超时和失败均保留 picks，通过只追加", async (t) => {
  const providers = [{ id: "p", models: ["old"], pickedFrom: [flash] }];
  const { open, save, live } = isolatedAuto(t, providers);
  const runner = open();
  runner.updateSettings({ mode: "target", targetPairs: [pair("p", flash)] });
  for (const scenario of ["missing", "refresh", "cancel", "429", "timeout", "400", "ok"]) {
    live("p", [flash]);
    const calls = [];
    runner._cli = async ([, cmd, , ...args]) => {
      calls.push(cmd);
      const result = { code: 0, stdout: "", stderr: "" };
      if (cmd === "refresh") {
        if (scenario === "missing") live("p", []);
        if (scenario === "refresh") result.code = 1;
      } else if (cmd === "test") {
        if (scenario === "cancel") { runner.cancelRun(); result.aborted = true; }
        else if (scenario === "timeout") result.timedOut = true;
        else if (scenario === "ok") result.stdout = `  ✓ chat       100 ms · ${flash}`;
        else result.stdout = `  ✗ chat       ${flash} · ${scenario} · ${scenario === "429" ? "rate limit" : "model not found"}`;
      } else if (cmd === "models") {
        assert.deepEqual(args, [`+${flash}`]);
        providers[0].models.push(flash);
        save("providers.json", { providers });
      }
      return result;
    };
    runner.startRun();
    await runner.runPromise;
    assert.equal(calls.includes("test"), !["missing", "refresh"].includes(scenario), scenario);
    assert.equal(calls.includes("models"), scenario === "ok", scenario);
    assert.deepEqual(providers[0].models, scenario === "ok" ? ["old", flash] : ["old"], scenario);
    const summary = runner.getState().last.providers[0];
    assert.equal(summary.ok + summary.failed + summary.unknown + summary.skipped + summary.untested, summary.modelsTotal);
  }
});

async function historyApi(t, dir) {
  const service = await startService({ port: 0, configDir: dir });
  t.after(() => service.close());
  return async (path = "", options, status = 200) => {
    const res = await fetch(`${service.url}api/history${path}`, options);
    assert.equal(res.status, status, path);
    return res.json();
  };
}

test("统一记录：按结束时间混排，重复加载与重开不重复，手动删除不影响自动", async (t) => {
  const { dir, save } = isolatedAuto(t, []);
  const at = (time) => `2026-01-01T${time}:00Z`;
  const recent = { runId: "shared", trigger: "schedule", finishedAt: Date.parse(at("09:30")), status: "done", counts: { modelsTested: 2 } };
  const old = { runId: "old", startedAt: Date.parse(at("08:30")), status: "error", error: "旧错误" };
  save("provider-health-history.json", { version: 1, records: [
    { id: "shared", finishedAt: at("09:48"), results: [{ id: "p", status: "ok" }] },
    { id: "manual", finishedAt: at("09:12"), results: [] },
  ] });
  save("provider-auto-state.json", { settings: { auto: false }, last: { ...recent, providers: [{ id: "p", tested: 2, oldPicks: ["old"] }] },
    history: [recent, old], fallbacks: [{ ...recent, runId: "extra" }], run: { id: "live", status: "running", pid: process.pid } });
  mkdirSync(join(dir, "provider-auto-details"));
  const doc = { runId: "shared", providers: { p: { models: [{ id: flash, kind: "ok" }] } } };
  save("provider-auto-details/old.json", doc);
  save("provider-auto-details/shared.json", { ...doc, runId: "wrong" });
  save("provider-auto-details.json", doc);
  for (let i = 0; i < 2; i++) {
    const api = await historyApi(t, dir);
    const list = await api();
    assert.deepEqual(await api(), list);
    assert.deepEqual(list.items.map((r) => r.id), ["shared", "auto:shared", "manual", "auto:old"]);
    assert.deepEqual(list.items.map((r) => r.source), ["manual", "auto", "manual", "auto"]);
    assert.ok(list.items.every((r) => !("providers" in r) && !("results" in r)));
    assert.equal((await api("/shared")).record.results.length, 1);
    const { record } = await api("/auto%3Ashared");
    assert.equal(record.trigger, "schedule");
    assert.equal(record.coverage, "partial");
    assert.deepEqual(record.providers[0].oldPicks, ["old"]);
    assert.deepEqual(record.providers[0].models, doc.providers.p.models);
    const missing = (await api("/auto:old")).record;
    assert.equal(missing.coverage, "summary");
    assert.equal(missing.error, "旧错误");
    assert.deepEqual(missing.providers, []);
    if (i === 1) {
      await api("/auto%3Ashared", { method: "DELETE" }, 404);
      assert.equal((await api("/delete", { method: "POST", body: JSON.stringify({ ids: ["auto:shared", "shared"] }) })).deleted, 1);
      assert.equal((await api("", { method: "DELETE" })).removed, 1);
      assert.deepEqual((await api("?keys=1")).keys, ["auto:old", "auto:shared"]);
    }
  }
});

test("统一记录：无人开页时完成、部分取消、异常、未匹配和刷新失败各留一轮，明细计数守恒", async (t) => {
  const { open, dir, live } = isolatedAuto(t, [{ id: "p", models: ["old"] }]);
  const runner = open();
  const pairs = [pair("p", flash), pair("p", mixed)];
  runner.updateSettings({ mode: "target", targetPairs: pairs, targetAddPicks: false });
  mkdirSync(join(dir, "provider-health-ledger.jsonl")); // 账本写入失败也必须收尾。
  const ids = [];
  for (const scenario of ["ok", "cancelled", "error", "no_match", "refresh_failed"]) {
    live("p", [flash, mixed]);
    runner._cli = async ([, cmd]) => {
      if (cmd === "refresh") {
        if (scenario === "no_match") live("p", [`${flash}-turbo`]);
        return { code: scenario === "refresh_failed" ? 1 : 0, stdout: "", stderr: "" };
      }
      if (scenario === "error") throw new Error("模拟 worker 出错");
      if (scenario === "cancelled") runner.cancelRun();
      const tail = scenario === "cancelled" ? "" : `\n  ✗ chat ${mixed} · 429 · rate limit`;
      return { code: 0, stdout: `  ✓ chat 100 ms · ${flash}${tail}`, stderr: "" };
    };
    const { runId } = runner.startRun(ids.length ? "manual" : "schedule");
    assert.equal(runner.finishedRuns().length, ids.length);
    await runner.runPromise;
    ids.unshift(runId);
    assert.deepEqual(open().finishedRuns().map((r) => r.runId), ids);
  }
  const api = await historyApi(t, dir);
  const { items } = await api();
  assert.deepEqual(items.map((r) => r.runId), ids);
  assert.deepEqual(items.map((r) => r.status), ["done", "done", "error", "cancelled", "done"]);
  assert.deepEqual(items.map((r) => r.counts.modelsTested), [0, 0, 0, 1, 2]);
  assert.equal(items[0].refreshFailed, 1);
  assert.equal(items[1].noMatch, 1);
  assert.match(items[2].error, /worker/);
  assert.equal(items[4].counts.modelsUnknown, 1);
  for (const item of items) {
    const { record } = await api(`/${encodeURIComponent(item.id)}`);
    assert.deepEqual(record.targetPairs, pairs);
    const [provider] = record.providers;
    const c = record.counts;
    assert.equal(c.modelsOk + c.modelsFailed + c.modelsUnknown + c.modelsSkipped + c.modelsUntested, c.modelsTotal);
    assert.equal(c.modelsTested, provider.models.length);
    assert.equal(c.modelsUntested, provider.untestedModels?.length || 0);
    if (item.status === "cancelled") assert.deepEqual(provider.untestedModels, [mixed]);
    if (item.noMatch) assert.deepEqual(provider.unmatchedModels, [flash, mixed]);
    if (item.refreshFailed) assert.equal(provider.unmatchedModels, undefined);
  }
});

test("统一记录：手动 50 条与自动 20 条独立保留，只有 last 时也可查，补测不占自动行", async (t) => {
  const { dir, save } = isolatedAuto(t, []);
  const history = Array.from({ length: 20 }, (_, i) => ({ runId: `r${i}`, finishedAt: 2000 - i, status: "done" }));
  save("provider-health-history.json", { version: 1, records: Array.from({ length: 50 }, (_, i) => ({ id: `m${i}` })) });
  save("provider-auto-state.json", { settings: { auto: false }, last: history[0], history });
  const api = await historyApi(t, dir);
  assert.equal((await api()).items.length, 70);
  save("provider-auto-state.json", { settings: { auto: false }, last: history[0], fallbacks: history.slice(1, 5) });
  assert.equal((await api()).items.length, 51);
  assert.equal((await api("/auto:r0")).record.coverage, "summary");
});

test("统一记录：连续快速运行按历史顺序保留最近 20 份明细，旧 last 的供应商汇总可恢复", async (t) => {
  const { dir, save, open, live } = isolatedAuto(t, [{ id: "p", models: ["old"] }]);
  save("provider-auto-state.json", { settings: { auto: false }, last: { runId: "legacy", status: "done", finishedAt: 1000, providers: [{ id: "old" }] } });
  save("provider-auto-details.json", { runId: "legacy", providers: { old: { models: [{ id: "saved", kind: "ok" }] } } });
  live("p", [flash]);
  const runner = open();
  runner.updateSettings({ mode: "target", targetPairs: [pair("p", flash)], targetAddPicks: false });
  runner._cli = async ([, cmd]) => ({ code: 0, stdout: cmd === "test" ? `  ✓ chat 100 ms · ${flash}` : "", stderr: "" });
  for (let i = 0; i < 21; i++) {
    runner.startRun();
    await runner.runPromise;
    if (!i) {
      assert.deepEqual(open().finishedRuns()[1].providers, [{ id: "old" }]);
      assert.equal(open().getDetails("legacy").providers.old.models[0].id, "saved");
    }
  }
  const runs = open().finishedRuns();
  assert.equal(runs.length, 20);
  assert.deepEqual(readdirSync(join(dir, "provider-auto-details")).sort(), runs.map((r) => `${r.runId}.json`).sort());
  for (const { runId } of runs) assert.equal(runner.getDetails(runId).summaries[0].tested, 1);
});

test("统一记录：全量无候选仍显示刷新失败，刷新阶段取消不把未核验的目标算作未匹配", async (t) => {
  const { dir, open, live } = isolatedAuto(t, [{ id: "p", models: [] }]);
  const runner = open();
  runner.updateSettings({ mode: "all" });
  runner._cli = async () => ({ code: 1, timedOut: true, stdout: "", stderr: "" });
  runner.startRun();
  await runner.runPromise;
  live("p", [flash]);
  runner.updateSettings({ mode: "target", targetPairs: [pair("p", flash)] });
  runner._cli = async () => {
    runner.cancelRun();
    return { code: 1, aborted: true, stdout: "", stderr: "" };
  };
  runner.startRun();
  await runner.runPromise;
  const api = await historyApi(t, dir);
  const { items: [cancelled, timeout] } = await api();
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.noMatch, 0);
  assert.equal((await api(`/${cancelled.id}`)).record.providers[0].unmatchedModels, undefined);
  assert.equal(timeout.refreshFailed, 1);
  assert.equal(timeout.counts.modelsTotal, 0);
  assert.equal((await api(`/${timeout.id}`)).record.providers[0].refresh, "timeout");
});

test("统一记录：旧通配规则多批追加中取消，保留旧勾选并记录已写入的变化", async (t) => {
  const old = Array.from({ length: 183 }, (_, i) => `old-${i}`);
  const added = Array.from({ length: 181 }, (_, i) => `new-${i}`);
  const provider = { id: "p", models: [...old] };
  const { dir, open, save, live } = isolatedAuto(t, [provider]);
  live("p", added);
  save("provider-auto-state.json", { settings: { auto: false, mode: "target", targetModels: ["new-*"] } });
  const runner = open();
  const writes = [];
  runner._cli = async ([, cmd, , ...args]) => {
    if (cmd === "models") {
      writes.push(args);
      provider.models.push(...args.map((m) => m.slice(1)));
      save("providers.json", { providers: [provider] });
      runner.cancelRun();
    }
    const stdout = cmd === "test" ? args.map((m) => `  ✓ chat 100 ms · ${m}`).join("\n") : "";
    return { code: 0, stdout, stderr: "" };
  };
  const { runId } = runner.startRun();
  await runner.runPromise;
  assert.deepEqual(writes, [added.slice(0, 180).map((m) => `+${m}`)]);
  const api = await historyApi(t, dir);
  const { record } = await api(`/auto:${runId}`);
  assert.equal(record.status, "cancelled");
  assert.equal(record.counts.providersChanged, 1);
  assert.deepEqual(record.providers[0].oldPicks, old);
  assert.deepEqual(record.providers[0].newPicks, [...old, ...added.slice(0, 180)]);
});
