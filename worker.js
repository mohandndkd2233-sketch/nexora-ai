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

    if (!env.AI) {
      return json({
        error: "Workers AI binding is not configured",
        stage: "AI_BINDING"
      }, 503);
    }

    try {
      let body;
      let rawBody = "";

      try {
        rawBody = await request.text();

        if (!rawBody.trim()) {
          return json({
            error: "Request body is empty",
            stage: "REQUEST_BODY"
          }, 400);
        }

        try {
          body = JSON.parse(rawBody);
        } catch (error) {
          return json({
            error: "Request body is not valid JSON",
            stage: "REQUEST_BODY",
            receivedBody: rawBody.slice(0, 500),
            details: String(error.message || error)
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

استخرج البيانات فقط دون اختراع أي معلومة.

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
- لا تحسب الإجمالي.
- تجاهل رسائل المتابعة غير المتعلقة بالطلب.
- لا تخمّن المحافظة من العنوان.
- لا تضف بيانات غير موجودة.
- اذكر الحقول الناقصة في missingFields.
- لا تكتب أي شرح خارج JSON.
`;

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
          resultPreview: JSON.stringify(result ?? null).slice(0, 1000)
        }, 502);
      }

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
            // توحيد أنواع البيانات
      order.customerName =
        typeof order.customerName === "string"
          ? order.customerName.trim()
          : "";

      order.phones = Array.isArray(order.phones)
        ? order.phones
            .filter(phone => phone !== null && phone !== undefined)
            .map(phone => String(phone).trim())
            .filter(Boolean)
        : [];

      order.governorate =
        typeof order.governorate === "string"
          ? order.governorate.trim()
          : "";

      order.address =
        typeof order.address === "string"
          ? order.address.trim()
          : "";

      order.products = order.products.map(product => ({
        name: typeof product?.name === "string"
          ? product.name.trim()
          : "",
        quantity: Number.isFinite(Number(product?.quantity)) &&
          product?.quantity !== null &&
          product?.quantity !== ""
            ? Number(product.quantity)
            : null,
        unitPrice: Number.isFinite(Number(product?.unitPrice)) &&
          product?.unitPrice !== null &&
          product?.unitPrice !== ""
            ? Number(product.unitPrice)
            : null
      }));

      // مراجعة النواقص بصورة مستقلة عن Granite
      const missingFields = [];

      if (!order.customerName) {
        missingFields.push("customerName");
      }

      if (order.phones.length === 0) {
        missingFields.push("phones");
      }

      if (!order.governorate) {
        missingFields.push("governorate");
      }

      if (!order.address) {
        missingFields.push("address");
      }

      if (order.products.length === 0) {
        missingFields.push("products");
      }

      order.products.forEach((product, index) => {
        if (!product.name) {
          missingFields.push(`products[${index}].name`);
        }

        if (
          product.quantity === null ||
          product.quantity <= 0
        ) {
          missingFields.push(`products[${index}].quantity`);
        }

        if (
          product.unitPrice === null ||
          product.unitPrice < 0
        ) {
          missingFields.push(`products[${index}].unitPrice`);
        }
      });

      if (
        order.shipping === null ||
        order.shipping === undefined ||
        order.shipping === ""
      ) {
        order.shipping = null;
      } else {
        const shipping = Number(order.shipping);
        order.shipping = Number.isFinite(shipping) && shipping >= 0
          ? shipping
          : null;
      }

      if (
        order.discount === null ||
        order.discount === undefined ||
        order.discount === ""
      ) {
        order.discount = null;
      } else {
        const discount = Number(order.discount);
        order.discount = Number.isFinite(discount) && discount >= 0
          ? discount
          : null;
      }

      // دمج النواقص المكتشفة مع نواقص النموذج
      const modelMissingFields = Array.isArray(order.missingFields)
        ? order.missingFields
        : [];

      order.missingFields = [
        ...new Set([
          ...modelMissingFields,
          ...missingFields
        ])
      ];

      order.warnings = Array.isArray(order.warnings)
        ? order.warnings
        : [];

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
