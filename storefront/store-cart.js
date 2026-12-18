/* =========================================
   NEXORA CUSTOMER CART + CHECKOUT
   VERSION 2.2.0
   NX-CART-004
========================================= */

(function () {
    "use strict";

    const API_URL =
        "https://nexora-store-api.am9227862.workers.dev";

    const MAX_ITEM_QUANTITY = 999;

    const GOVERNORATES = [
        "القاهرة", "الجيزة", "الإسكندرية", "القليوبية",
        "الشرقية", "الدقهلية", "الغربية", "المنوفية",
        "البحيرة", "كفر الشيخ", "دمياط", "بورسعيد",
        "الإسماعيلية", "السويس", "شمال سيناء", "جنوب سيناء",
        "بني سويف", "الفيوم", "المنيا", "أسيوط",
        "سوهاج", "قنا", "الأقصر", "أسوان",
        "البحر الأحمر", "الوادي الجديد", "مطروح"
    ];

    const state = {
        items: [],
        shippingRates: {},
        shippingAvailable: false,
        shippingLoading: false,
        shippingError: "",
        slug: "",
        customer: {
            name: "",
            phone: "",
            governorate: "",
            area: "",
            address: "",
            note: ""
        },
        submitting: false,
        pendingOrderRequest: null
    };

    const money = value =>
        Number(value || 0).toLocaleString("ar-EG", {
            maximumFractionDigits: 2
        }) + " جنيه";

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);
    }

    function normalizeText(value) {
        return String(value || "")
            .trim()
            .replace(/\s+/g, " ");
    }

    function normalizeRates(raw) {
        if (typeof raw === "string") {
            try {
                raw = JSON.parse(raw);
            } catch (_) {
                raw = {};
            }
        }

        if (raw && typeof raw === "object" && raw.stringValue) {
            try {
                raw = JSON.parse(raw.stringValue);
            } catch (_) {
                raw = {};
            }
        }

        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
            return {};
        }

        const result = {};

        Object.keys(raw).forEach(key => {
            const cleanKey = normalizeText(key);
            const value = Number(raw[key]);

            if (cleanKey && Number.isFinite(value) && value >= 0) {
                result[cleanKey] = value;
            }
        });

        return result;
    }

    function getStoreSlug() {
        const match = window.location.pathname.match(/\/store\/([^/]+)/);
        if (!match) return "";

        try {
            const slug = decodeURIComponent(match[1]);
            return /^[a-z0-9-]{3,40}$/.test(slug) ? slug : "";
        } catch (_) {
            // A malformed percent-encoding in the URL must not crash cart startup.
            return "";
        }
    }

    function getProductId(product) {
        return String(
            product?.id ||
            product?.productId ||
            product?.documentId ||
            ""
        );
    }

    function getProductPrice(product) {
        const price = Number(product?.price);
        return Number.isFinite(price) && price >= 0 ? price : 0;
    }

    function getItemQuantity(item) {
        return Math.max(1, Number(item.quantity) || 1);
    }

    function getCartItemKey(item) {
        return [getProductId(item.product), item.color || "", item.size || ""].map(encodeURIComponent).join("::");
    }

    function getCartTotal() {
        return state.items.reduce((total, item) => {
            return total +
                getProductPrice(item.product) *
                getItemQuantity(item);
        }, 0);
    }

    function getCartCount() {
        return state.items.reduce((total, item) => {
            return total + getItemQuantity(item);
        }, 0);
    }

    function getShippingRate(governorate) {
        const selected = normalizeText(governorate);
        if (!selected) return null;

        const key = Object.keys(state.shippingRates).find(item => {
            return normalizeText(item) === selected;
        });

        return key === undefined
            ? null
            : Number(state.shippingRates[key]);
    }

    async function loadShippingRates() {
        const slug = state.slug || getStoreSlug();

        if (!slug) {
            state.shippingAvailable = false;
            state.shippingError = "رابط المتجر غير صحيح";
            return;
        }

        state.shippingLoading = true;
        state.shippingError = "";

        try {
            const response = await fetch(
                `${API_URL}/store/${encodeURIComponent(slug)}`
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || "تعذر تحميل أسعار الشحن");
            }

            const store = result.store || result.data?.store || result;

            const rawRates =
                store.shippingRates ??
                result.shippingRates ??
                store.shipping_rates ??
                {};

            state.shippingRates = normalizeRates(rawRates);
            state.shippingAvailable =
                Object.keys(state.shippingRates).length > 0;

            if (!state.shippingAvailable) {
                state.shippingError = "أسعار الشحن غير متاحة حاليًا";
            }

        } catch (error) {
            state.shippingRates = {};
            state.shippingAvailable = false;
            state.shippingError =
                error.message || "تعذر تحميل أسعار الشحن";
        } finally {
            state.shippingLoading = false;
        }
    }

    function addProduct(product, variants = {}) {
        if (!product || product.available === false) return;

        const id = getProductId(product);
        if (!id) {
            console.error("NEXORA CART: Product ID is missing");
            return;
        }

        const selectedColor = normalizeText(variants.color || "");
        const selectedSize = normalizeText(variants.size || "");
        const existing = state.items.find(item => getProductId(item.product) === id && item.color === selectedColor && item.size === selectedSize);

        if (existing) {
            if (existing.quantity >= MAX_ITEM_QUANTITY) {
                alert("الحد الأقصى للمنتج الواحد هو 999 قطعة.");
                return;
            }
            existing.quantity += 1;
        } else {
            state.items.push({ product: product, quantity: 1, color: selectedColor, size: selectedSize });
        }

        render();
        openCart();
    }

    function changeQuantity(productId, amount) {
        const item = state.items.find(entry => getCartItemKey(entry) === String(productId));

        if (!item) return;

        const nextQuantity = item.quantity + Number(amount);

        if (!Number.isInteger(nextQuantity)) return;
        if (nextQuantity > MAX_ITEM_QUANTITY) {
            alert("الحد الأقصى للمنتج الواحد هو 999 قطعة.");
            return;
        }

        item.quantity = nextQuantity;

        if (item.quantity <= 0) {
            state.items = state.items.filter(entry => getCartItemKey(entry) !== String(productId));
        }

        render();
    }

    function removeProduct(productId) {
        state.items = state.items.filter(item => getCartItemKey(item) !== String(productId));

        render();
                                 }
       function createCartUI() {
        if (document.getElementById("nexoraCartPanel")) return;

        const style = document.createElement("style");

        style.textContent = `
            #nexoraCartPanel {
                position: fixed;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                width: min(92%, 480px);
                max-height: 88vh;
                overflow-y: auto;
                background: #070d1b;
                color: #fff;
                border: 1px solid #e9ae36;
                border-radius: 18px;
                padding: 20px;
                z-index: 999999;
                display: none;
                box-shadow: 0 15px 50px rgba(0,0,0,.65);
                direction: rtl;
                font-family: inherit;
            }

            #nexoraCartPanel * {
                box-sizing: border-box;
            }

            #nexoraCartPanel .nx-cart-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                border-bottom: 1px solid rgba(233,174,54,.3);
                padding-bottom: 14px;
                margin-bottom: 16px;
            }

            #nexoraCartPanel .nx-cart-title {
                color: #e9ae36;
                font-size: 19px;
                font-weight: 800;
            }

            #nexoraCartPanel button {
                cursor: pointer;
                font-family: inherit;
            }

            #nexoraCartPanel .nx-close {
                background: transparent;
                border: 0;
                color: #fff;
                font-size: 25px;
            }

            #nexoraCartPanel .nx-cart-item {
                display: flex;
                gap: 12px;
                align-items: center;
                padding: 12px;
                margin-bottom: 10px;
                background: #101a2d;
                border: 1px solid rgba(233,174,54,.18);
                border-radius: 12px;
            }

            #nexoraCartPanel .nx-item-info {
                flex: 1;
                min-width: 0;
            }

            #nexoraCartPanel .nx-item-name {
                font-weight: 700;
                margin-bottom: 6px;
                overflow-wrap: anywhere;
            }

            #nexoraCartPanel .nx-item-price {
                color: #e9ae36;
                font-size: 13px;
            }

            #nexoraCartPanel .nx-quantity {
                display: flex;
                align-items: center;
                gap: 9px;
                margin-top: 8px;
            }

            #nexoraCartPanel .nx-quantity button {
                width: 27px;
                height: 27px;
                border-radius: 7px;
                border: 1px solid #e9ae36;
                background: transparent;
                color: #e9ae36;
                font-size: 17px;
            }

            #nexoraCartPanel .nx-remove {
                background: transparent;
                color: #ff7777;
                border: 0;
                font-size: 12px;
                margin-top: 6px;
            }

            #nexoraCartPanel .nx-field {
                margin: 12px 0;
            }

            #nexoraCartPanel .nx-field label {
                display: block;
                margin-bottom: 6px;
                font-size: 13px;
                color: #d5d9e2;
            }

            #nexoraCartPanel .nx-field input,
            #nexoraCartPanel .nx-field select,
            #nexoraCartPanel .nx-field textarea {
                width: 100%;
                padding: 12px;
                border-radius: 9px;
                border: 1px solid #283650;
                background: #101a2d;
                color: #fff;
                outline: none;
                font-family: inherit;
                font-size: 14px;
            }

            #nexoraCartPanel .nx-field input:focus,
            #nexoraCartPanel .nx-field select:focus,
            #nexoraCartPanel .nx-field textarea:focus {
                border-color: #e9ae36;
            }

            #nexoraCartPanel .nx-summary {
                background: #101a2d;
                border: 1px solid rgba(233,174,54,.25);
                border-radius: 12px;
                padding: 13px;
                margin-top: 16px;
            }

            #nexoraCartPanel .nx-summary-row {
                display: flex;
                justify-content: space-between;
                gap: 10px;
                margin: 8px 0;
                font-size: 14px;
            }

            #nexoraCartPanel .nx-grand-total {
                color: #e9ae36;
                font-size: 17px;
                font-weight: 800;
                border-top: 1px solid rgba(233,174,54,.25);
                padding-top: 10px;
            }

            #nexoraCartPanel .nx-submit {
                width: 100%;
                padding: 14px;
                border: 0;
                border-radius: 10px;
                margin-top: 14px;
                background: linear-gradient(135deg,#e9ae36,#bd8120);
                color: #070d1b;
                font-size: 15px;
                font-weight: 900;
            }

            #nexoraCartPanel .nx-submit:disabled {
                opacity: .55;
                cursor: not-allowed;
            }

            #nexoraCartPanel .nx-empty {
                text-align: center;
                padding: 25px 10px;
                color: #aeb8ca;
            }

            #nexoraCartPanel .nx-shipping-note {
                font-size: 12px;
                color: #e9ae36;
                margin-top: 8px;
            }

            #nexoraCartBackdrop {
                position: fixed;
                inset: 0;
                background: rgba(0,0,0,.68);
                z-index: 999998;
                display: none;
            }
        `;

        document.head.appendChild(style);

        const backdrop = document.createElement("div");
        backdrop.id = "nexoraCartBackdrop";

        const panel = document.createElement("div");
        panel.id = "nexoraCartPanel";

        panel.innerHTML = `
            <div class="nx-cart-head">
                <div class="nx-cart-title">سلة المشتريات</div>
                <button class="nx-close" id="nxCartClose">×</button>
            </div>

            <div id="nxCartItems"></div>

            <div id="nxCartCheckout">
                <div class="nx-field">
                    <label>الاسم بالكامل</label>
                    <input id="nxCustomerName" type="text"
                        placeholder="اكتب اسمك">
                </div>

                <div class="nx-field">
                    <label>رقم الهاتف</label>
                    <input id="nxCustomerPhone" type="tel"
                        placeholder="01xxxxxxxxx">
                </div>

                <div class="nx-field">
                    <label>المحافظة</label>
                    <select id="nxCustomerGovernorate">
                        <option value="">اختر المحافظة</option>
                        ${GOVERNORATES.map(name =>
                            `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`
                        ).join("")}
                    </select>
                </div>

                <div class="nx-field">
                    <label>المنطقة / المركز</label>
                    <input id="nxCustomerArea" type="text"
                        placeholder="المنطقة أو المركز">
                </div>

                <div class="nx-field">
                    <label>العنوان بالتفصيل</label>
                    <textarea id="nxCustomerAddress" rows="2"
                        placeholder="اكتب عنوان التوصيل بالتفصيل"></textarea>
                </div>

                <div class="nx-field">
                    <label>ملاحظات إضافية (اختياري)</label>
                    <textarea id="nxCustomerNote" rows="2"
                        placeholder="أي تفاصيل إضافية"></textarea>
                </div>
            </div>

            <div class="nx-summary">
                <div class="nx-summary-row">
                    <span>إجمالي المنتجات</span>
                    <strong id="nxProductsTotal">0 جنيه</strong>
                </div>

                <div class="nx-summary-row">
                    <span>الشحن</span>
                    <strong id="nxShippingTotal">غير محدد</strong>
                </div>

                <div class="nx-summary-row nx-grand-total">
                    <span>الإجمالي النهائي</span>
                    <strong id="nxGrandTotal">غير محدد</strong>
                </div>

                <div class="nx-shipping-note" id="nxShippingMessage"></div>
            </div>

            <button class="nx-submit" id="nxSubmitOrder">
                تأكيد الطلب
            </button>
        `;

        document.body.appendChild(backdrop);
        document.body.appendChild(panel);

        document.getElementById("nxCartClose")
            .addEventListener("click", closeCart);

        backdrop.addEventListener("click", closeCart);

        document.getElementById("nxCustomerGovernorate")
            .addEventListener("change", event => {
                state.customer.governorate = event.target.value;
                updateTotals();
            });

        document.getElementById("nxSubmitOrder")
            .addEventListener("click", submitOrder);
    }

    function openCart() {
        createCartUI();

        document.getElementById("nexoraCartBackdrop").style.display = "block";
        document.getElementById("nexoraCartPanel").style.display = "block";

        render();
    }

    function closeCart() {
        const backdrop = document.getElementById("nexoraCartBackdrop");
        const panel = document.getElementById("nexoraCartPanel");

        if (backdrop) backdrop.style.display = "none";
        if (panel) panel.style.display = "none";
    }

    function renderItems() {
        const container = document.getElementById("nxCartItems");
        if (!container) return;

        if (!state.items.length) {
            container.innerHTML =
                `<div class="nx-empty">السلة فارغة حاليًا</div>`;
            return;
        }

        container.innerHTML = state.items.map(item => {
            const product = item.product;
            const id = escapeHTML(getCartItemKey(item));

            return `
                <div class="nx-cart-item">
                    <div class="nx-item-info">
                        <div class="nx-item-name">
                            ${escapeHTML(product.name || "منتج")}
                        </div>

                        <div class="nx-item-price">
                            ${money(getProductPrice(product))}
                        </div>
                        ${(item.color || item.size) ? '<div style="font-size:12px;color:#c2cada;margin-top:4px">' + (item.color ? 'اللون: ' + escapeHTML(item.color) : '') + (item.size ? ' · المقاس: ' + escapeHTML(item.size) : '') + '</div>' : ''}

                        <div class="nx-quantity">
                            <button data-action="minus"
                                data-id="${id}">−</button>

                            <strong>${getItemQuantity(item)}</strong>

                            <button data-action="plus"
                                data-id="${id}">+</button>
                        </div>

                        <button class="nx-remove"
                            data-action="remove"
                            data-id="${id}">حذف المنتج</button>
                    </div>
                </div>
            `;
        }).join("");

        container.querySelectorAll("button[data-action]")
            .forEach(button => {
                button.addEventListener("click", () => {
                    const id = button.dataset.id;
                    const action = button.dataset.action;

                    if (action === "plus") changeQuantity(id, 1);
                    if (action === "minus") changeQuantity(id, -1);
                    if (action === "remove") removeProduct(id);
                });
            });
    }
       function updateTotals() {
        const productsTotal = getCartTotal();
        const governorate = state.customer.governorate;
        const shipping = getShippingRate(governorate);

        const productsElement =
            document.getElementById("nxProductsTotal");

        const shippingElement =
            document.getElementById("nxShippingTotal");

        const grandElement =
            document.getElementById("nxGrandTotal");

        const messageElement =
            document.getElementById("nxShippingMessage");

        if (!productsElement) return;

        productsElement.textContent = money(productsTotal);

        if (state.shippingLoading) {
            shippingElement.textContent = "جارٍ التحميل...";
            grandElement.textContent = "غير محدد";
            messageElement.textContent = "جارٍ تحميل أسعار الشحن";
            return;
        }

        if (!governorate) {
            shippingElement.textContent = "اختر المحافظة";
            grandElement.textContent = "غير محدد";
            messageElement.textContent = "";
            return;
        }

        if (shipping === null) {
            shippingElement.textContent = "غير متاح";
            grandElement.textContent = "غير محدد";
            messageElement.textContent =
                state.shippingError || "الشحن غير متاح لهذه المحافظة";
            return;
        }

        shippingElement.textContent = money(shipping);
        grandElement.textContent = money(productsTotal + shipping);
        messageElement.textContent = "";
    }

    function render() {
        createCartUI();
        renderItems();
        updateTotals();

        const count = getCartCount();

        document.querySelectorAll("[data-nexora-cart-count]")
            .forEach(element => {
                element.textContent = count;
            });
    }

    async function submitOrder() {
        if (state.submitting) return;

        if (!state.items.length) {
            alert("السلة فارغة");
            return;
        }

        const name = normalizeText(
            document.getElementById("nxCustomerName").value
        );

        const phone = normalizeText(
            document.getElementById("nxCustomerPhone").value
        );

        const governorate = normalizeText(
            document.getElementById("nxCustomerGovernorate").value
        );

        const area = normalizeText(
            document.getElementById("nxCustomerArea").value
        );

        const address = normalizeText(
            document.getElementById("nxCustomerAddress").value
        );

        const note = normalizeText(
            document.getElementById("nxCustomerNote").value
        );

        if (!name || !phone || !governorate || !address) {
            alert("من فضلك أكمل الاسم ورقم الهاتف والمحافظة والعنوان");
            return;
        }

        if (getShippingRate(governorate) === null) {
            alert("سعر الشحن لهذه المحافظة غير متاح حاليًا");
            return;
        }

        const slug = state.slug || getStoreSlug();

        if (!slug) {
            alert("تعذر تحديد رابط المتجر");
            return;
        }

        const payload = {
            name,
            phone,
            governorate,
            area,
            address,
            note,
            items: state.items.map(item => ({
                productId: getProductId(item.product),
                quantity: getItemQuantity(item),
                color: item.color || "",
                size: item.size || ""
            }))
        };

        const button = document.getElementById("nxSubmitOrder");

        state.submitting = true;
        if (button) {
            button.disabled = true;
            button.textContent = "جارٍ إرسال الطلب...";
        }

        const pendingRequestStorageKey =
            `AIONARCH_ORDER_REQUEST_${slug}`;

        try {
            // Reuse the same ID when the exact same order is retried.
            // Store only an order fingerprint and opaque ID, never customer details.
            const fingerprintBytes = await crypto.subtle.digest(
                "SHA-256",
                new TextEncoder().encode(JSON.stringify(payload))
            );
            const fingerprint = Array.from(new Uint8Array(fingerprintBytes))
                .map(byte => byte.toString(16).padStart(2, "0"))
                .join("");

            let pendingRequest = state.pendingOrderRequest;
            try {
                const storedRequest = JSON.parse(
                    localStorage.getItem(pendingRequestStorageKey) || "null"
                );
                if (storedRequest) pendingRequest = storedRequest;
            } catch (_) {
                // Keep the in-memory request ID when browser storage is blocked.
            }

            const requestId =
                pendingRequest &&
                pendingRequest.fingerprint === fingerprint &&
                /^[A-Za-z0-9_-]{20,80}$/.test(pendingRequest.requestId || "")
                    ? pendingRequest.requestId
                    : (crypto.randomUUID
                        ? crypto.randomUUID()
                        : "nx" + Date.now().toString(36) + Math.random().toString(36).slice(2));

            payload.requestId = requestId;
            state.pendingOrderRequest = { fingerprint, requestId };
            try {
                localStorage.setItem(
                    pendingRequestStorageKey,
                    JSON.stringify(state.pendingOrderRequest)
                );
            } catch (_) {
                // The in-memory ID still protects retries during this page session.
            }

            const response = await fetch(
                `${API_URL}/store/${encodeURIComponent(slug)}/orders`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(payload)
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || result.message || "تعذر إرسال الطلب"
                );
            }

            try {
                localStorage.removeItem(pendingRequestStorageKey);
            } catch (_) {}
            state.pendingOrderRequest = null;

            state.items = [];
            render();

            alert(
                "تم إرسال طلبك بنجاح\nرقم الطلب: " +
                (result.orderId || result.id || "تم التسجيل")
            );

            closeCart();

        } catch (error) {
            alert(error.message || "حدث خطأ أثناء إرسال الطلب");
        } finally {
            state.submitting = false;

            const submitButton =
                document.getElementById("nxSubmitOrder");

            if (submitButton) {
                submitButton.disabled = false;
                submitButton.textContent = "تأكيد الطلب";
            }
        }
    }

    async function init() {
        state.slug = getStoreSlug();

        createCartUI();

        await loadShippingRates();

        render();
    }

    window.NEXORA_CART = {
        add: addProduct,
        open: openCart,
        close: closeCart,
        render: render,
        refreshShipping: async function () {
            await loadShippingRates();
            render();
        },
        getItems: function () {
            return state.items;
        }
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

})();
