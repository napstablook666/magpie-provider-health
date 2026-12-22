(function installProviderHealthApi(root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ProviderHealthApi = api;
})(typeof window !== "undefined" ? window : globalThis, (root) => {
  const HTTP_SCHEME = /^https?:\/\//i;
  const MIN_PORT = 1;
  const MAX_PORT = 65535;

  function validPort(value) {
    const port = Number(value);
    return Number.isInteger(port) && port >= MIN_PORT && port <= MAX_PORT ? port : null;
  }

  function pathPart(path) {
    return String(path || "").replace(/^\/+/, "");
  }

  function serviceBase(value) {
    if (typeof value !== "string" || !HTTP_SCHEME.test(value.trim())) return null;
    try {
      const base = new URL(value.trim());
      base.pathname = base.pathname.endsWith("/") ? base.pathname : base.pathname + "/";
      base.search = "";
      base.hash = "";
      return base;
    } catch {
      return null;
    }
  }

  async function resolveApiUrl(path, context = {}) {
    const locationLike = context.location ?? root.location;
    const target = pathPart(path);
    if (locationLike && (locationLike.protocol === "http:" || locationLike.protocol === "https:")) {
      return new URL(target, locationLike.href).href;
    }

    const magpie = context.magpie ?? root.magpie;
    const service = serviceBase(magpie?.service);
    if (service) return new URL(target, service).href;

    let options = null;
    try {
      options = await magpie?.options?.get?.();
    } catch {
      // A missing bridge is reported below instead of guessing a service port.
    }
    const port = validPort(options?.port);
    if (port != null) return `http://127.0.0.1:${port}/${target}`;

    throw new Error("无法确定本地体检服务地址：请通过 Magpie 页面桥接打开此页面");
  }

  async function apiFetch(path, init, context = {}) {
    const fetchImpl = context.fetch ?? root.fetch;
    if (typeof fetchImpl !== "function") throw new Error("当前环境没有可用的 fetch");
    return fetchImpl(await resolveApiUrl(path, context), init);
  }

  async function readModelCatalog(request, previousModels = []) {
    const previous = Array.isArray(previousModels) ? previousModels : [];
    try {
      const response = await request();
      if (!response?.ok) throw new Error(`HTTP ${response?.status ?? "unknown"}`);
      const body = await response.json();
      if (!Array.isArray(body?.models)) throw new Error("Invalid model catalog response");
      return { ok: true, models: body.models };
    } catch (error) {
      return { ok: false, models: previous, error };
    }
  }

  return Object.freeze({ apiFetch, readModelCatalog, resolveApiUrl });
});
