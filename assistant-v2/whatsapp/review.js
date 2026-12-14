/**
 * Human review gate for WhatsApp V2 draft extraction.
 *
 * This validates a proposed human-reviewed draft only. It deliberately does
 * not create orders, call Firebase, or grant permission to persist anything.
 */

const isNonEmpty = value => typeof value === "string" && value.trim().length > 0;
const isPositiveInteger = value => Number.isInteger(value) && value > 0 && value <= 999;
const isNonNegativeAmount = value => Number.isFinite(value) && value >= 0;
const isEgyptianPhone = value => {
  let digits = String(value ?? "").replace(/[٠-٩۰-۹]/gu, ch => {
    const arabic = "٠١٢٣٤٥٦٧٨٩";
    const persian = "۰۱۲۳۴۵۶۷۸۹";
    const index = arabic.indexOf(ch);
    return String(index >= 0 ? index : persian.indexOf(ch));
  }).replace(/\D/gu, "");
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length === 12) digits = digits.slice(2);
  if (digits.length === 10 && /^1[0125]/u.test(digits)) digits = "0" + digits;
  return /^01[0125]\d{8}$/u.test(digits);
};

export function validateHumanReviewedDraft(draft, review = {}) {
  const errors = [];
  if (!draft || draft.mode !== "draft_only" || !draft.order) {
    return {
      valid: false,
      persistenceAllowed: false,
      errors: ["invalid_draft_envelope"]
    };
  }

  const order = draft.order;
  const customer = review.customer || {};
  const items = Array.isArray(review.items) ? review.items : [];

  if (review.confirmed !== true) errors.push("human_confirmation_required");
  if (!isNonEmpty(review.reviewedBy)) errors.push("reviewer_identity_required");
  if (order.metadata?.conversationReviewRequired === true && review.conversationReviewed !== true) {
    errors.push("multi_sender_conversation_review_required");
  }

  for (const field of ["customerName", "phone", "governorate", "address"]) {
    if (!isNonEmpty(customer[field])) errors.push("customer_" + field + "_must_be_confirmed");
  }
  if (isNonEmpty(customer.phone) && !isEgyptianPhone(customer.phone)) {
    errors.push("customer_phone_must_be_valid_egyptian_mobile");
  }

  if (!Array.isArray(order.items) || order.items.length === 0) {
    errors.push("at_least_one_item_required");
  } else if (items.length !== order.items.length) {
    errors.push("every_extracted_item_must_be_reviewed");
  }

  items.forEach((item, index) => {
    if (!isNonEmpty(item.catalogProductId)) errors.push("item_" + index + "_catalog_product_required");
    if (!isPositiveInteger(item.quantity)) errors.push("item_" + index + "_valid_quantity_required");
    if (!isNonNegativeAmount(item.unitPrice)) errors.push("item_" + index + "_unit_price_confirmation_required");
  });

  if (!Object.prototype.hasOwnProperty.call(review, "shippingFee") ||
      !isNonNegativeAmount(review.shippingFee)) {
    errors.push("shipping_fee_must_be_explicitly_confirmed");
  }
  if (!Object.prototype.hasOwnProperty.call(review, "discount") ||
      !isNonNegativeAmount(review.discount)) {
    errors.push("discount_must_be_explicitly_confirmed");
  }

  return {
    valid: errors.length === 0,
    persistenceAllowed: false,
    errors,
    reviewedBy: isNonEmpty(review.reviewedBy) ? review.reviewedBy.trim() : null,
    // No persistence payload is emitted by this client-independent gate.
    normalized: errors.length === 0 ? {
      customer: {
        customerName: customer.customerName.trim(),
        phone: customer.phone.trim(),
        governorate: customer.governorate.trim(),
        address: customer.address.trim()
      },
      items: items.map(item => ({
        catalogProductId: item.catalogProductId.trim(),
        quantity: item.quantity,
        unitPrice: item.unitPrice
      })),
      shippingFee: review.shippingFee,
      discount: review.discount
    } : null
  };
}
