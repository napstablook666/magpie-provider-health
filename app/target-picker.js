// 搜索键和分组键只用于展示。选择集合始终以两个完整 ID 为键，允许其中包含斜杠。
function pairKey({ providerId, modelId }) {
  return JSON.stringify([providerId, modelId]);
}

function searchKey(text) {
  return String(text ?? "").toLowerCase().replace(/v(?=\d)/g, "").replace(/[\s._:/-]+/g, "");
}

function matchesTerm(key, term) {
  // 以数字结尾的独立版本词不能只匹配下一版本的前几位（如 4.1 与 4.10）。
  if (!/\d$/.test(term)) return key.includes(term);
  for (let i = key.indexOf(term); i !== -1; i = key.indexOf(term, i + 1)) {
    if (!/\d/.test(key.charAt(i + term.length))) return true;
  }
  return false;
}

function family(id) {
  // 只在版本与档位都明确时收拢变体。保留数字边界（4.10 ≠ 4.1），未知后缀单列。
  const match = id.match(/^(.+?)[\s._-]+v?(\d+(?:[._-]\d+)*)[\s._-]+(flash|pro|lite|mini|max|plus|turbo|haiku|sonnet|opus)(?:[-:._](?:\d{4,8}|\d+[km]|fast|free|turbo))*$/i);
  if (!match) return { key: `id:${id.toLowerCase()}`, title: id };
  const [, name, version, tier] = match;
  const title = `${name} V${version.replace(/[_-]/g, ".")} ${tier}`;
  return { key: `family:${title.toLowerCase()}`, title };
}

export class TargetSelection {
  constructor(pairs = []) {
    this.selected = new Map();
    this.set(pairs, true);
  }

  set(rows, checked) {
    for (const row of rows) {
      if (checked) this.selected.set(pairKey(row), { providerId: row.providerId, modelId: row.modelId });
      else this.selected.delete(pairKey(row));
    }
  }

  pairs() {
    return [...this.selected.values()];
  }

  view(catalog, { query, providers, includeOff }) {
    const terms = query.trim().split(/\s+/).map(searchKey).filter(Boolean);
    const wanted = new Set(providers);
    const available = new Set();
    const groups = new Map();
    const visible = [];
    for (const { id: providerId, name, off, models } of catalog) {
      if ((off && !includeOff) || (wanted.size && !wanted.has(providerId))) continue;
      const providerKeys = [searchKey(name), searchKey(providerId)];
      for (const modelId of models) {
        const row = { providerId, modelId, name, off };
        const key = pairKey(row);
        if (available.has(key)) continue;
        available.add(key);
        const model = searchKey(modelId);
        if (!terms.every((q) => matchesTerm(model, q) || providerKeys.some((s) => matchesTerm(s, q)))) continue;
        const group = family(modelId);
        if (!groups.has(group.key)) groups.set(group.key, { ...group, rows: [] });
        groups.get(group.key).rows.push(row);
        visible.push(row);
      }
    }
    return { available, groups: [...groups.values()], visible };
  }
}

export function createTargetPicker({ $, esc, readScope, onChange, request }) {
  let catalog = [];
  let catalogNote = "正在读取模型目录…";
  let selection = new TargetSelection();
  let legacy = null;
  let loading = false;
  const folded = new Set();
  const chosen = (row) => selection.selected.has(pairKey(row));

  function render() {
    const query = $("targetQuery").value;
    const { available, groups, visible } = selection.view(catalog, { query, ...readScope() });
    const count = new Set(visible.map((row) => row.providerId)).size;
    $("targetCount").textContent = catalogNote || `${count} 家供应商 · ${visible.length} 项命中`;
    $("targetAll").disabled = !visible.length;
    $("targetAll").onclick = () => change(visible, true);
    const box = $("targetGroups");
    box.innerHTML = groups.map(({ key, title, rows }, index) => `
      <section class="target-group">
        <div class="row between">
          <button type="button" class="ghost group-title" aria-expanded="${!folded.has(key)}" aria-controls="targetRows${index}">${esc(title)}</button>
          <div class="row"><span class="hint"></span><button type="button" class="group-action"></button></div>
        </div>
        <div id="targetRows${index}" ${folded.has(key) ? "hidden" : ""}>${rows.map((row) => `
          <label class="target-row"><input type="checkbox"><span>${esc(row.name)} <small>${esc(row.providerId)}${row.off ? " · 已停用" : ""}</small></span><code>${esc(row.modelId)}</code></label>`).join("")}</div>
      </section>`).join("") || `<p class="empty">${esc(catalogNote || (query.trim() ? "没有匹配的模型，试试其他关键词" : "当前供应商范围内没有可选模型"))}</p>`;

    const updates = groups.map(({ key, rows }, index) => {
      const section = box.children[index];
      const toggle = section.querySelector(".group-title");
      const action = section.querySelector(".group-action");
      const inputs = section.querySelectorAll("input");
      toggle.onclick = () => {
        if (folded.has(key)) folded.delete(key);
        else folded.add(key);
        toggle.setAttribute("aria-expanded", String(!folded.has(key)));
        $("targetRows" + index).hidden = folded.has(key);
      };
      inputs.forEach((input, i) => { input.onchange = () => change([rows[i]], input.checked); });
      return () => {
        const n = rows.filter(chosen).length;
        section.querySelector(".hint").textContent = `已选 ${n} / ${rows.length}`;
        action.textContent = `${n === rows.length ? "取消本组" : "整组选中"} · ${rows.length} 项`;
        action.onclick = () => change(rows, n !== rows.length);
        inputs.forEach((input, i) => { input.checked = chosen(rows[i]); });
      };
    });

    function change(rows, checked) {
      selection.set(rows, checked);
      update();
      onChange();
    }

    function update() {
      updates.forEach((refresh) => refresh());
      const pairs = selection.pairs();
      const missing = pairs.filter((pair) => !available.has(pairKey(pair))).length;
      $("targetPicked").textContent = `查看已选 · ${pairs.length} 项` + (missing && !catalogNote ? `（${missing} 项不在当前范围或目录中）` : "");
      $("targetChosen").innerHTML = pairs.map((pair) => `<button type="button" title="移除此项">${esc(pair.providerId)} · ${esc(pair.modelId)}${!catalogNote && !available.has(pairKey(pair)) ? " · 未匹配" : ""} ×</button>`).join("") || "请勾选至少一项";
      Array.from($("targetChosen").children).forEach((button, i) => {
        button.onclick = () => {
          change([pairs[i]], false);
          ($("targetChosen").children[i] || $("targetChosen").lastElementChild || $("targetPicked")).focus();
        };
      });
    }
    update();
  }

  async function load() {
    if (loading) return;
    loading = true;
    $("targetRefresh").disabled = true;
    try {
      const body = await request("api/model-catalog?view=pairs");
      if (!Array.isArray(body?.providers)) throw new Error("缺少供应商目录");
      catalog = body.providers;
      catalogNote = "";
    } catch (error) {
      catalog = [];
      catalogNote = "读取目录失败：" + error.message;
    } finally {
      loading = false;
      $("targetRefresh").disabled = false;
      render();
    }
  }

  function reset(settings) {
    legacy = !settings.targetPairs && settings.targetModels?.length ? settings.targetModels : null;
    selection = new TargetSelection(settings.targetPairs || []);
    $("targetLegacy").hidden = !legacy;
    $("targetFixed").hidden = Boolean(legacy);
    $("targetRules").textContent = legacy?.join("、") || "";
    render();
  }

  $("targetConvert").onclick = () => {
    legacy = null;
    $("targetLegacy").hidden = true;
    $("targetFixed").hidden = false;
    $("targetQuery").focus();
    onChange();
  };
  $("targetQuery").addEventListener("input", render);
  $("targetRefresh").onclick = load;
  return { load, render, reset, pairs: () => legacy ? null : selection.pairs() };
}
