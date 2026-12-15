import { reviewWhatsAppConversation } from "./integration/index.js";
import { parseWhatsAppText } from "./whatsapp/parser.js";
import { extractWhatsAppSegments } from "./whatsapp/ai-extractor.js";
import { resolveSmartActionCommand } from "./smart-actions/command.js";
import { planUniversalCommand } from "../assistant-v3/command-planner.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const FIREBASE_WEB_API_KEY = "AIzaSyAe930cuMaFr2MgDpKTcr8-aSjNWz18zSo";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

function cors(request, env) {
  const origin = request.headers.get("origin") || "";
  const configured = new Set([
    "https://nexora-7pe.pages.dev",
    ...(env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean)
  ]);
  // Allow only this Pages project’s HTTPS preview deployments, not arbitrary *.pages.dev origins.
  const isNexoraPreview = /^https:\/\/[a-z0-9-]+\.nexora-7pe\.pages\.dev$/i.test(origin);
  return origin && (configured.has(origin) || isNexoraPreview)
    ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "authorization, content-type", "vary": "Origin" }
    : {};
}
function send(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...cors(request, env) } });
}

async function verifyActiveMerchant(request, env) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return { ok: false, status: 401, error: "login_required" };
  const idToken = authorization.slice(7).trim();
  if (!idToken || idToken.length > 10000) return { ok: false, status: 401, error: "invalid_token" };

  let identity;
  try {
    const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_WEB_API_KEY, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken })
    });
    if (!response.ok) return { ok: false, status: 401, error: "invalid_token" };
    identity = (await response.json()).users?.[0];
  } catch {
    return { ok: false, status: 502, error: "identity_verification_unavailable" };
  }
  if (!identity || identity.disabled || !identity.localId) return { ok: false, status: 401, error: "invalid_or_disabled_account" };

  try {
    // Store API is another Worker in this Cloudflare account. Use a service
    // binding; public fetch to its workers.dev URL can fail with Cloudflare 1042.
    if (!env.STORE_API || typeof env.STORE_API.fetch !== "function") {
      return { ok: false, status: 503, error: "store_api_service_binding_missing" };
    }
    const response = await env.STORE_API.fetch(new Request("https://nexora-store-api.internal/merchant/me", {
      method: "GET",
      headers: { authorization: "Bearer " + idToken, accept: "application/json" }
    }));
    if (response.status === 401 || response.status === 403) return { ok: false, status: 403, error: "active_merchant_required", diagnostic: { storeApiStatus: response.status } };
    if (!response.ok) {
      let upstreamError = null;
      let upstreamBodyType = "unknown";
      let upstreamBodyPreview = "";
      try {
        upstreamBodyType = response.headers.get("content-type") || "unknown";
        const rawBody = await response.clone().text();
        try {
          const failure = JSON.parse(rawBody);
          upstreamError = typeof failure.error === "string" ? failure.error.slice(0, 100) : null;
          upstreamBodyPreview = Object.keys(failure).slice(0, 8).join(",");
        } catch {
          upstreamBodyPreview = rawBody.replace(/\\s+/g, " ").slice(0, 140);
        }
      } catch {}
      return {
        ok: false,
        status: 502,
        error: "merchant_verification_failed",
        diagnostic: {
          storeApiStatus: response.status,
          upstreamError,
          upstreamBodyType,
          upstreamBodyPreview
        }
      };
    }
    const account = await response.json();
    if (account.authenticated !== true || account.merchant?.uid !== identity.localId || account.merchant?.status !== "active") {
      return { ok: false, status: 403, error: "active_merchant_required" };
    }
    return { ok: true, uid: identity.localId };
  } catch {
    return { ok: false, status: 502, error: "merchant_verification_unavailable" };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request, env) });

    if (request.method === "GET" && url.pathname === "/health") {
      return send(request, env, {
        ok: true, service: "nexora-assistant-v2", version: "0.2.0",
        capabilities: { whatsappDraftReview: true, smartActionResolution: true,
          smartActionExecution: "client_firestore_audited", persistence: "existing_app_adapters",
          aiProvider: Boolean(env.AI), aiModel: env.AI ? (env.AI_MODEL || "@cf/meta/llama-3.1-8b-instruct") : null,
          claudeFallback: false, firebaseIdentityVerification: true, activeMerchantCheck: true,
          storeApiServiceBinding: Boolean(env.STORE_API) }
      });
    }
    if (request.method !== "POST") return send(request, env, { ok: false, error: "method_not_allowed" }, 405);
    if (!["/api/whatsapp/review", "/api/smart-actions/resolve", "/api/commands/plan"].includes(url.pathname)) {
      return send(request, env, { ok: false, error: "not_found" }, 404);
    }

    const auth = await verifyActiveMerchant(request, env);
    if (!auth.ok) return send(request, env, { ok: false, error: auth.error, ...(auth.diagnostic ? { diagnostic: auth.diagnostic } : {}) }, auth.status);

    const size = Number(request.headers.get("content-length") || 0);
    if (size > 200000) return send(request, env, { ok: false, error: "payload_too_large" }, 413);
    let body;
    try { body = await request.json(); }
    catch { return send(request, env, { ok: false, error: "invalid_json" }, 400); }

    if (url.pathname === "/api/whatsapp/review") {
      if (typeof body.text !== "string" || body.text.length > 150000)
        return send(request, env, { ok: false, error: "text_required_or_too_large" }, 400);
      const parsed = parseWhatsAppText(body.text);
      const ai = await extractWhatsAppSegments(env, parsed.segments || []);
      return send(request, env, {
        ...reviewWhatsAppConversation(body.text, body.reviews || {}, ai.extractions, ai.summary),
        authenticatedUid: auth.uid
      });
    }
    if (url.pathname === "/api/smart-actions/resolve") {
      if (typeof body.commandText !== "string" || body.commandText.length > 4000)
        return send(request, env, { ok: false, error: "command_text_required_or_too_large" }, 400);
      return send(request, env, { ...resolveSmartActionCommand(body.commandText), authenticatedUid: auth.uid });
    }

    if (url.pathname === "/api/commands/plan") {
      if (typeof body.commandText !== "string" || body.commandText.length > 4000)
        return send(request, env, { ok: false, error: "command_text_required_or_too_large" }, 400);
      const plan = await planUniversalCommand(env, body.commandText);
      return send(request, env, { ...plan, authenticatedUid: auth.uid });
    }
  }
};
