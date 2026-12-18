import { planAssistantCommand } from "./index.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers:cors });
    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ ok:true, service:"aionarch-assistant-v3-planner", mode:"plan-only", writesEnabled:false }, { headers:cors });
    }
    if (url.pathname !== "/api/assistant/plan" || request.method !== "POST") {
      return Response.json({ ok:false, error:"not_found" }, { status:404, headers:cors });
    }
    try {
      const body = await request.json();
      if (typeof body?.message !== "string" || body.message.length > 4000) {
        return Response.json({ ok:false, error:"invalid_message" }, { status:400, headers:cors });
      }
      return Response.json(planAssistantCommand(body.message), { headers:cors });
    } catch {
      return Response.json({ ok:false, error:"invalid_json" }, { status:400, headers:cors });
    }
  }
};
