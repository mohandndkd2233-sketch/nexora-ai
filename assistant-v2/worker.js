import {
  reviewWhatsAppConversation,
  runSmartActionCommand
} from "./integration/index.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function authorized(request, env) {
  const expected = env.ASSISTANT_API_TOKEN;
  const supplied = request.headers.get("authorization") || "";
  return typeof expected === "string" && expected.length >= 32 &&
    supplied === "Bearer " + expected;
}

function corsHeaders(request, env) {
  const origin = request.headers.get("origin");
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(v => v.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "vary": "Origin"
  };
}

function respond(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...corsHeaders(request, env) }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return respond(request, env, {
        ok: true,
        service: "nexora-assistant-v2",
        version: "0.1.0",
        capabilities: {
          whatsappDraftReview: true,
          smartActionsCommandResolution: true,
          smartActionsExecution: false,
          persistence: false,
          aiProvider: false
        }
      });
    }

    if (request.method !== "POST") {
      return respond(request, env, { ok: false, error: "method_not_allowed" }, 405);
    }

    if (!authorized(request, env)) {
      return respond(request, env, {
        ok: false,
        error: env.ASSISTANT_API_TOKEN ? "unauthorized" : "service_not_configured"
      }, env.ASSISTANT_API_TOKEN ? 401 : 503);
    }

    const length = Number(request.headers.get("content-length") || 0);
    if (length > 200_000) {
      return respond(request, env, { ok: false, error: "payload_too_large" }, 413);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return respond(request, env, { ok: false, error: "invalid_json" }, 400);
    }

    if (url.pathname === "/api/whatsapp/review") {
      if (typeof body.text !== "string" || body.text.length > 150_000) {
        return respond(request, env, { ok: false, error: "text_required_or_too_large" }, 400);
      }
      return respond(request, env, reviewWhatsAppConversation(body.text, body.reviews || {}));
    }

    if (url.pathname === "/api/smart-actions/resolve") {
      if (typeof body.commandText !== "string" || body.commandText.length > 4_000) {
        return respond(request, env, { ok: false, error: "command_text_required_or_too_large" }, 400);
      }
      const { resolveSmartActionCommand } = await import("./smart-actions/command.js");
      return respond(request, env, resolveSmartActionCommand(body.commandText));
    }

    if (url.pathname === "/api/smart-actions/execute") {
      return respond(request, env, {
        ok: false,
        error: "smart_actions_server_adapters_not_connected",
        executionEnabled: false
      }, 501);
    }

    return respond(request, env, { ok: false, error: "not_found" }, 404);
  }
};
