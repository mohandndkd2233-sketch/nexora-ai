export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    };

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8"
        }
      });

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return json({
        error: "Method not allowed"
      }, 405);
    }

    if (!env.AI) {
      return json({
        error: "Workers AI binding is not configured",
        stage: "AI_BINDING"
      }, 503);
    }

    try {
      let body;
      let rawBody = "";

      // قراءة محتوى الطلب وفحص JSON
      try {
        rawBody = await request.text();

        if (!rawBody.trim()) {
          return json({
            error: "Request body is empty",
            stage: "REQUEST_BODY",
            contentType: request.headers.get("content-type")
          }, 400);
        }

        try {
          body = JSON.parse(rawBody);
        } catch (parseError) {
          return json({
            error: "Request body is not valid JSON",
            stage: "REQUEST_BODY",
            receivedBody: rawBody.slice(0, 500),
            bodyLength: rawBody.length,
            contentType: request.headers.get("content-type"),
            details: String(parseError.message || parseError)
          }, 400);
        }

      } catch (error) {
        return json({
          error: "Could not read request body",
          stage: "REQUEST_BODY_READ",
          details: String(error.message || error)
        }, 400);
      }

      const message = String(body?.message || "").trim();

      if (!message || message.length > 15000) {
        return json({
          error: "Invalid message",
          stage: "MESSAGE_VALIDATION"
        }, 400);
      }

      const systemPrompt = `
أنت محرك استخراج طلبات تجارية لمتاجر مصرية.
مهمتك استخراج البيانات فقط دون اختراع أي معلومة.

أعد JSON صالحًا فقط بهذا الشكل:

{
  "customerName": "",
  "phones": [],
  "governorate": "",
  "address": "",
  "products": [
    {
      "name": "",
      "quantity": null,
      "unitPrice": null
    }
  ],
  "shipping": null,
  "discount": null,
  "note": "",
  "missingFields": [],
  "warnings": []
}

القواعد:

- استخرج كل المنتجات دون دمجها.
- لا تعتبر رقم الهاتف أو الشحن سعر منتج.
- لا تخترع الكمية أو السعر.
- استخدم null عند عدم معرفة رقم.
- لا تحسب الإجمالي؛ سيحسبه النظام لاحقًا.
- تجاهل رسائل المتابعة غير المتعلقة بالطلب.
- لا تخمّن المحافظة من العنوان إذا لم تكن واضحة.
- لا تضف تاريخًا أو رقم طلب من عندك.
- لا تكتب أي شرح خارج JSON.
`;
            // الاتصال بنموذج Granite
      let result;

      try {
        result = await env.AI.run(
          "@cf/ibm-granite/granite-4.0-h-micro",
          {
            messages: [
              {
                role: "system",
                content: systemPrompt
              },
              {
                role: "user",
                content: message
              }
            ],
            temperature: 0.1,
            max_tokens: 1500
          }
        );

      } catch (error) {
        return json({
          error: "Could not connect to Workers AI",
          stage: "AI_REQUEST",
          details: String(error.message || error)
        }, 502);
      }

      // استخراج رد النموذج
      let output = "";

      if (typeof result === "string") {
        output = result.trim();

      } else {
        const content =
          result?.response ??
          result?.choices?.[0]?.message?.content ??
          result?.choices?.[0]?.text ??
          "";

        output = typeof content === "string"
          ? content.trim()
          : "";
      }

      if (!output) {
        return json({
          error: "Granite returned an empty response",
          stage: "EMPTY_RESPONSE",
          resultType: typeof result,
          resultKeys: result && typeof result === "object"
            ? Object.keys(result)
            : [],
          resultPreview: JSON.stringify(result ?? null).slice(0, 1000)
        }, 502);
      }

      // تنظيف الرد وتحويله إلى JSON
      let order;

      try {
        const cleanedOutput = output
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/, "")
          .replace(/\s*```$/, "")
          .trim();

        order = JSON.parse(cleanedOutput);

      } catch (error) {
        return json({
          error: "Granite response is not valid JSON",
          stage: "JSON_PARSE",
          details: String(error.message || error),
          responsePreview: output.slice(0, 1000)
        }, 502);
      }

      // التحقق من بنية الطلب
      if (
        !order ||
        typeof order !== "object" ||
        Array.isArray(order) ||
        !Array.isArray(order.products)
      ) {
        return json({
          error: "Invalid order structure",
          stage: "ORDER_VALIDATION"
        }, 502);
      }

      return json({
        success: true,
        order
      });

    } catch (error) {
      return json({
        error: "Unable to analyze the order",
        stage: "WORKER",
        details: String(error.message || error)
      }, 500);
    }
  }
};
