// 本地合并功能的回归护栏：
// 1) 页面脚本 / 内联脚本 / 资源引用都能通过语法与存在性检查（防止改 HTML/CSS/JS 时漏检）；
// 2) 仅签到的 API 签到不进入手动体检、模型补全目录和自动体检范围；
// 3) 指定模型匹配与全新静态入口（auto.html / auto-icon.svg）保持可用。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _internal } from "../lib/server.mjs";
import { isExcludedProvider, modelMatchesPattern, targetCandidates } from "../lib/auto-magpie.mjs";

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
