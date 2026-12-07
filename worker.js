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
      return json({ error: "Method not allowed" }, 405);
    }

    if (!env.GEMINI_API_KEY) {
      return json({
        error: "AI service is not configured",
        stage: "API_KEY"
      }, 503);
    }

    try {
      let body;

      try {
        body = await request.json();
      } catch {
        return json({
          error: "Request body is not valid JSON",
          stage: "REQUEST_BODY"
        }, 400);
      }

      const message = String(body?.message || "").trim();

      if (!message || message.length > 15000) {
        return json({
          error: "Invalid message",
          stage: "MESSAGE_VALIDATION"
        }, 400);
      }

      const prompt = `
أنت محرك استخراج طلبات تجارية لمتاجر مصرية.
استخرج البيانات من رسالة العميل دون اختراع أي معلومة.

أعد JSON فقط بهذا الشكل:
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

قواعد:
- استخرج كل المنتجات دون دمجها.
- لا تعتبر رقم الهاتف أو الشحن سعر منتج.
- لا تخترع الكمية أو السعر.
- استخدم null عند عدم معرفة رقم.
- لا تحسب الإجمالي؛ سيحسبه النظام لاحقًا.
- تجاهل رسائل المتابعة غير المتعلقة بالطلب.
- لا تخمّن المحافظة من العنوان إذا لم تكن واضحة.

رسالة العميل:
${message}
`;
            let response;

      try {
        response = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": env.GEMINI_API_KEY
            },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [{ text: prompt }]
                }
              ],
              generationConfig: {
                temperature: 0.1,
                responseMimeType: "application/json"
              }
            })
          }
        );
      } catch (error) {
        return json({
          error: "Could not connect to Gemini",
          stage: "NETWORK",
          details: String(error.message || error)
        }, 502);
      }

      if (!response.ok) {
        const providerError = await response.text();

        return json({
          error: "Gemini rejected the request",
          stage: "GEMINI_API",
          providerStatus: response.status,
          details: providerError.slice(0, 1200)
        }, 502);
      }

      let result;

      try {
        result = await response.json();
      } catch (error) {
        return json({
          error: "Gemini returned an invalid response",
          stage: "GEMINI_RESPONSE",
          details: String(error.message || error)
        }, 502);
      }

      const output =
        result.candidates?.[0]?.content?.parts
          ?.map(part => part.text || "")
          .join("")
          .trim();

      if (!output) {
        return json({
          error: "Gemini returned no analysis text",
          stage: "EMPTY_RESPONSE",
          finishReason: result.candidates?.[0]?.finishReason || null,
          promptFeedback: result.promptFeedback || null
        }, 502);
      }

      let order;

      try {
        order = JSON.parse(output);
      } catch (error) {
        return json({
          error: "Gemini response is not valid JSON",
          stage: "JSON_PARSE",
          details: String(error.message || error),
          responsePreview: output.slice(0, 500)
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
