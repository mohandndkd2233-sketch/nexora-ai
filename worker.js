
export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return Response.json(
        { error: "Method not allowed" },
        { status: 405, headers: corsHeaders }
      );
    }

    if (!env.GEMINI_API_KEY) {
      return Response.json(
        { error: "AI service is not configured" },
        { status: 503, headers: corsHeaders }
      );
    }

    try {
      const body = await request.json();
      const message = String(body.message || "").trim();

      if (!message || message.length > 15000) {
        return Response.json(
          { error: "Invalid message" },
          { status: 400, headers: corsHeaders }
        );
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

      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
        encodeURIComponent(env.GEMINI_API_KEY),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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

      if (!response.ok) {
        return Response.json(
          { error: "AI provider request failed" },
          { status: 502, headers: corsHeaders }
        );
      }

      const result = await response.json();
      const output = result.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!output) {
        throw new Error("Empty AI response");
      }

      const order = JSON.parse(output);

      return Response.json(
        { success: true, order },
        { headers: corsHeaders }
      );

    } catch (error) {
      return Response.json(
        { error: "Unable to analyze the order" },
        { status: 500, headers: corsHeaders }
      );
    }
  }
};

