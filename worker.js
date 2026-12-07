// =====================================
// NEXORA AI ENGINE
// NX-AI - MULTI ORDERS SUPPORT
// FIXED VERSION
// =====================================

// استخراج الطلبات من رد Granite
function parseModelOrders(output) {
  const cleaned = output
    .replace(/```json\s*/gi, "")
    .replace(/```/g, "")
    .trim();

  let parsed;

  try {
    parsed = JSON.parse(cleaned);
  } catch (error) {
    // دعم عدة كائنات JSON متتابعة
    const objects = [];
    let start = -1;
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < cleaned.length; i++) {
      const char = cleaned[i];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
        continue;
      }

      if (char === '"') {
        inString = true;
        continue;
      }

      if (char === "{") {
        if (depth === 0) start = i;
        depth++;
      } else if (char === "}") {
        depth--;

        if (depth < 0) {
          throw new Error("Invalid JSON structure");
        }

        if (depth === 0 && start !== -1) {
          const chunk = cleaned.slice(start, i + 1);

          try {
            objects.push(JSON.parse(chunk));
          } catch (parseError) {
            throw new Error("Invalid JSON object in model response");
          }

          start = -1;
        }
      }
    }

    if (depth !== 0 || objects.length === 0) {
      throw new Error("Could not extract valid JSON orders");
    }

    parsed = objects;
  }

  if (Array.isArray(parsed)) {
    return parsed;
  }

  if (parsed && Array.isArray(parsed.orders)) {
    return parsed.orders;
  }

  if (parsed && typeof parsed === "object") {
    return [parsed];
  }

  throw new Error("Invalid orders response structure");
}


// مراجعة بيانات كل طلب وتنظيف النواقص
function normalizeOrder(order) {
  if (
    !order ||
    typeof order !== "object" ||
    Array.isArray(order)
  ) {
    throw new Error("Invalid order object");
  }

  const normalized = {
    customerName:
      typeof order.customerName === "string"
        ? order.customerName.trim()
        : "",

    phones: Array.isArray(order.phones)
      ? order.phones
          .filter(phone => phone !== null && phone !== undefined)
          .map(phone => String(phone).trim())
          .filter(Boolean)
      : [],

    governorate:
      typeof order.governorate === "string"
        ? order.governorate.trim()
        : "",

    address:
      typeof order.address === "string"
        ? order.address.trim()
        : "",

    products: Array.isArray(order.products)
      ? order.products.map(product => {
          const quantity =
            product?.quantity !== null &&
            product?.quantity !== undefined &&
            product?.quantity !== "" &&
            Number.isFinite(Number(product.quantity))
              ? Number(product.quantity)
              : null;

          const unitPrice =
            product?.unitPrice !== null &&
            product?.unitPrice !== undefined &&
            product?.unitPrice !== "" &&
            Number.isFinite(Number(product.unitPrice))
              ? Number(product.unitPrice)
              : null;

          return {
            name:
              typeof product?.name === "string"
                ? product.name.trim()
                : "",
            quantity,
            unitPrice
          };
        })
      : [],

    shipping: null,
    discount: null,

    note:
      typeof order.note === "string"
        ? order.note.trim()
        : "",

    missingFields: [],

    warnings: Array.isArray(order.warnings)
      ? order.warnings
          .filter(item => typeof item === "string")
      : []
  };

  // مراجعة الشحن
  if (
    order.shipping !== null &&
    order.shipping !== undefined &&
    order.shipping !== ""
  ) {
    const value = Number(order.shipping);

    if (Number.isFinite(value) && value >= 0) {
      normalized.shipping = value;
    }
  }

  // مراجعة الخصم
  if (
    order.discount !== null &&
    order.discount !== undefined &&
    order.discount !== ""
  ) {
    const value = Number(order.discount);

    if (Number.isFinite(value) && value >= 0) {
      normalized.discount = value;
    }
  }

  // اكتشاف النواقص من البيانات الفعلية فقط
  const missing = [];

  if (!normalized.customerName) {
    missing.push("customerName");
  }

  if (normalized.phones.length === 0) {
    missing.push("phones");
  }

  if (!normalized.governorate) {
    missing.push("governorate");
  }

  if (!normalized.address) {
    missing.push("address");
  }

  if (normalized.products.length === 0) {
    missing.push("products");
  }

  normalized.products.forEach((product, index) => {
    if (!product.name) {
      missing.push(`products[${index}].name`);
    }

    if (
      product.quantity === null ||
      product.quantity <= 0
    ) {
      missing.push(`products[${index}].quantity`);
    }

    if (
      product.unitPrice === null ||
      product.unitPrice < 0
    ) {
      missing.push(`products[${index}].unitPrice`);
    }
  });

  // القائمة النهائية موحدة وبدون تكرار
  normalized.missingFields = [...new Set(missing)];

  return normalized;
}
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
      return new Response(null, {
        headers: corsHeaders
      });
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
      // قراءة الرسالة
      let body;
      const rawBody = await request.text();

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

      const message = String(body?.message || "").trim();

      if (!message || message.length > 15000) {
        return json({
          error: "Invalid message",
          stage: "MESSAGE_VALIDATION"
        }, 400);
      }

      // تعليمات Granite
      const systemPrompt = `
أنت محرك استخراج طلبات تجارية لمتاجر مصرية.

قد تحتوي الرسالة على طلب واحد أو عدة طلبات.

أعد JSON صالحًا فقط بهذا الشكل:

{
  "orders": [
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
  ]
}

القواعد:

- ضع كل طلب مستقل داخل orders.
- لا تدمج طلبات عملاء مختلفين.
- الطلب الواحد يكون عنصرًا واحدًا داخل القائمة.
- اجمع منتجات العميل الواحد داخل طلبه فقط.
- استخرج أرقام الهواتف المرتبطة بكل طلب.
- لا تخلط بيانات عميل مع عميل آخر.
- لا تخترع أي معلومة.
- لا تعتبر رقم الهاتف أو الشحن سعر منتج.
- لا تخترع الكمية أو السعر.
- استخدم null عند عدم معرفة رقم.
- لا تحسب الإجمالي.
- تجاهل رسائل المتابعة غير المتعلقة بالطلب.
- لا تخمّن المحافظة من العنوان.
- استخدم اسم المحافظة كما ورد في الرسالة.
- لا تكتب أي شرح خارج JSON.
`;

      // الاتصال بـ Granite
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
            max_tokens: 2500
          }
        );
      } catch (error) {
        return json({
          error: "Could not connect to Workers AI",
          stage: "AI_REQUEST",
          details: String(error.message || error)
        }, 502);
      }

      // قراءة رد النموذج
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
          stage: "EMPTY_RESPONSE"
        }, 502);
      }

      // استخراج الطلبات
      let extractedOrders;

      try {
        extractedOrders = parseModelOrders(output);
      } catch (error) {
        return json({
          error: "Granite response could not be parsed",
          stage: "JSON_PARSE",
          details: String(error.message || error),
          responsePreview: output.slice(0, 2000)
        }, 502);
      }

      if (extractedOrders.length === 0) {
        return json({
          error: "No orders found",
          stage: "NO_ORDERS"
        }, 502);
      }

      // مراجعة كل طلب بشكل مستقل
      let orders;

      try {
        orders = extractedOrders.map(order =>
          normalizeOrder(order)
        );
      } catch (error) {
        return json({
          error: "Order validation failed",
          stage: "ORDER_VALIDATION",
          details: String(error.message || error)
        }, 502);
      }

      // النتيجة النهائية
      return json({
        success: true,
        ordersCount: orders.length,
        orders
      });

    } catch (error) {
      return json({
        error: "Unable to analyze the message",
        stage: "WORKER",
        details: String(error.message || error)
      }, 500);
    }
  }
};
