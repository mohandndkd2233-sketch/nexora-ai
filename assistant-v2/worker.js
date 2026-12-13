import { reviewWhatsAppConversation } from "./integration/index.js";
import { resolveSmartActionCommand } from "./smart-actions/command.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

function cors(request, env) {
  const origin = request.headers.get("origin");
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
  return origin && allowed.includes(origin)
    ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "authorization, content-type", "vary": "Origin" }
    : {};
}
function send(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...cors(request, env) } });
}
function isAuthorized(request, env) {
  const secret = env.ASSISTANT_API_TOKEN;
  return typeof secret === "string" && secret.length >= 32 &&
    request.headers.get("authorization") === "Bearer " + secret;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request, env) });

    if (request.method === "GET" && url.pathname === "/health") {
      return send(request, env, {
        ok: true, service: "nexora-assistant-v2", version: "0.1.0",
        capabilities: { whatsappDraftReview: true, smartActionResolution: true,
          smartActionExecution: false, persistence: false, aiProvider: false }
      });
    }
    if (request.method !== "POST") return send(request, env, { ok: false, error: "method_not_allowed" }, 405);
    if (!isAuthorized(request, env)) {
      const configured = typeof env.ASSISTANT_API_TOKEN === "string";
      return send(request, env, { ok: false, error: configured ? "unauthorized" : "service_not_configured" }, configured ? 401 : 503);
    }
    const size = Number(request.headers.get("content-length") || 0);
    if (size > 200000) return send(request, env, { ok: false, error: "payload_too_large" }, 413);
    let body;
    try { body = await request.json(); }
    catch { return send(request, env, { ok: false, error: "invalid_json" }, 400); }

    if (url.pathname === "/api/whatsapp/review") {
      if (typeof body.text !== "string" || body.text.length > 150000)
        return send(request, env, { ok: false, error: "text_required_or_too_large" }, 400);
      return send(request, env, reviewWhatsAppConversation(body.text, body.reviews || {}));
    }
    if (url.pathname === "/api/smart-actions/resolve") {
      if (typeof body.commandText !== "string" || body.commandText.length > 4000)
        return send(request, env, { ok: false, error: "command_text_required_or_too_large" }, 400);
      return send(request, env, resolveSmartActionCommand(body.commandText));
    }
    if (url.pathname === "/api/smart-actions/execute")
      return send(request, env, { ok: false, error: "server_adapters_not_connected", executionEnabled: false }, 501);
    return send(request, env, { ok: false, error: "not_found" }, 404);
  }
};
