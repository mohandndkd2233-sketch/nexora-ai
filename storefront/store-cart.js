
/* =====================================
NEXORA CUSTOMER CART + CHECKOUT
VERSION 2.0.0
NX-CART-002
===================================== */

(() => {
    "use strict";

    let cart = [];
    let cartButton = null;
    let cartPanel = null;
    let cartItems = null;
    let cartTotal = null;
    let cartCount = 0;
    let checkoutBox = null;
    let checkoutButton = null;
    let shippingRates = {};
    let selectedShipping = 0;

    const API_URL =
        "https://nexora-store-api.am9227862.workers.dev";

    const GOVERNORATES = [
        "القاهرة",
        "الجيزة",
        "الإسكندرية",
        "القليوبية",
        "الشرقية",
        "الدقهلية",
        "الغربية",
        "المنوفية",
        "البحيرة",
        "كفر الشيخ",
        "دمياط",
        "بورسعيد",
        "الإسماعيلية",
        "السويس",
        "شمال سيناء",
        "جنوب سيناء",
        "بني سويف",
        "الفيوم",
        "المنيا",
        "أسيوط",
        "سوهاج",
        "قنا",
        "الأقصر",
        "أسوان",
        "البحر الأحمر",
        "الوادي الجديد",
        "مطروح"
    ];

    const style = document.createElement("style");

    style.textContent = `
        .nx-cart-button {
            position: fixed;
            bottom: 22px;
            left: 20px;
            z-index: 1000;
            background: #e9ae36;
            color: #070d1b;
            border: 0;
            border-radius: 30px;
            padding: 14px 20px;
            font-weight: bold;
            font-size: 14px;
            cursor: pointer;
            box-shadow: 0 8px 25px #0008;
        }

        .nx-cart-panel {
            position: fixed;
            inset: 0;
            z-index: 1001;
            background: #0009;
            display: none;
            justify-content: center;
            align-items: flex-end;
        }

        .nx-cart-panel.open {
            display: flex;
        }

        .nx-cart-content {
            width: 100%;
            max-width: 550px;
            max-height: 90vh;
            overflow-y: auto;
            background: #101a2d;
            border: 1px solid #283650;
            border-radius: 20px 20px 0 0;
            padding: 20px;
            color: white;
        }

        .nx-cart-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 20px;
        }

        .nx-cart-header h2 {
            color: #e9ae36;
            font-size: 20px;
        }

        .nx-cart-close {
            background: transparent;
            border: 0;
            color: white;
            font-size: 25px;
            cursor: pointer;
        }

        .nx-cart-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 10px;
            padding: 13px 0;
            border-bottom: 1px solid #283650;
        }

        .nx-cart-item-name {
            font-size: 14px;
            line-height: 1.7;
        }

        .nx-cart-item-price {
            color: #e9ae36;
            font-size: 13px;
            margin-top: 5px;
        }

        .nx-cart-controls {
            display: flex;
            align-items: center;
            gap: 9px;
        }

        .nx-cart-controls button {
            width: 28px;
            height: 28px;
            border: 0;
            border-radius: 7px;
            background: #e9ae36;
            color: #070d1b;
            font-weight: bold;
            cursor: pointer;
        }

        .nx-cart-summary {
            margin-top: 20px;
            padding-top: 15px;
            border-top: 1px solid #283650;
        }

        .nx-cart-total,
        .nx-checkout-total-row {
            display: flex;
            justify-content: space-between;
            gap: 10px;
            color: #e9ae36;
            font-weight: bold;
            font-size: 17px;
        }

        .nx-cart-empty {
            color: #9ba6ba;
            text-align: center;
            padding: 25px 5px;
        }

        .nx-add-button,
        .nx-checkout-button {
            width: 100%;
            margin-top: 12px;
            padding: 13px;
            border: 0;
            border-radius: 9px;
            background: #e9ae36;
            color: #070d1b;
            font-weight: bold;
            cursor: pointer;
        }

        .nx-checkout-button:disabled {
            background: #455066;
            color: #aaa;
            cursor: not-allowed;
        }

        .nx-checkout-box {
            display: none;
            margin-top: 20px;
            padding-top: 18px;
            border-top: 1px solid #283650;
        }

        .nx-checkout-box.open {
            display: block;
        }

        .nx-checkout-box h3 {
            color: #e9ae36;
            margin-bottom: 15px;
            font-size: 18px;
        }

        .nx-checkout-field {
            margin-bottom: 13px;
        }

        .nx-checkout-field label {
            display: block;
            margin-bottom: 7px;
            font-size: 13px;
            color: #d7deeb;
        }

        .nx-checkout-field input,
        .nx-checkout-field select,
        .nx-checkout-field textarea {
            width: 100%;
            padding: 12px;
            border: 1px solid #34435e;
            border-radius: 8px;
            background: #070d1b;
            color: white;
            font: inherit;
            font-size: 14px;
            outline: none;
        }

        .nx-checkout-field input:focus,
        .nx-checkout-field select:focus,
        .nx-checkout-field textarea:focus {
            border-color: #e9ae36;
        }

        .nx-checkout-field textarea {
            min-height: 75px;
            resize: vertical;
        }

        .nx-shipping-row {
            display: flex;
            justify-content: space-between;
            margin: 14px 0;
            color: #d7deeb;
            font-size: 14px;
        }

        .nx-checkout-message {
            margin-top: 12px;
            padding: 11px;
            border-radius: 8px;
            font-size: 13px;
            line-height: 1.7;
            display: none;
        }

        .nx-checkout-message.error {
            display: block;
            background: #542b35;
            color: white;
        }

        .nx-checkout-message.success {
            display: block;
            background: #183c32;
            color: #b8f3d7;
        }
    `;

    document.head.appendChild(style);

    function getStoreSlug() {
        const parts = location.pathname
            .split("/")
            .filter(Boolean);

        return parts[0] === "store"
            ? parts[1] || ""
            : "";
    }

    function createCartUI() {

        cartButton = document.createElement("button");
        cartButton.className = "nx-cart-button";
        cartButton.textContent = "🛒 السلة (0)";
        cartButton.addEventListener("click", openCart);

        cartPanel = document.createElement("div");
        cartPanel.className = "nx-cart-panel";

        const content = document.createElement("div");
        content.className = "nx-cart-content";

        const header = document.createElement("div");
        header.className = "nx-cart-header";

        const title = document.createElement("h2");
        title.textContent = "سلة المشتريات";

        const close = document.createElement("button");
        close.className = "nx-cart-close";
        close.textContent = "×";
        close.addEventListener("click", closeCart);

        header.append(title, close);

        cartItems = document.createElement("div");

        const summary = document.createElement("div");
        summary.className = "nx-cart-summary";

        const totalRow = document.createElement("div");
        totalRow.className = "nx-cart-total";

        const label = document.createElement("span");
        label.textContent = "إجمالي المنتجات";

        cartTotal = document.createElement("span");
        cartTotal.textContent = "0 جنيه";

        totalRow.append(label, cartTotal);

        checkoutButton = document.createElement("button");
        checkoutButton.className = "nx-checkout-button";
        checkoutButton.textContent = "إتمام الطلب";
        checkoutButton.addEventListener("click", openCheckout);

        summary.append(totalRow, checkoutButton);

        checkoutBox = document.createElement("div");
        checkoutBox.className = "nx-checkout-box";

        content.append(
            header,
            cartItems,
            summary,
            checkoutBox
        );

        cartPanel.appendChild(content);

        cartPanel.addEventListener("click", event => {
            if (event.target === cartPanel) {
                closeCart();
            }
        });

        document.body.append(cartButton, cartPanel);

        renderCart();
    }

    function openCart() {
        cartPanel.classList.add("open");
    }

    function closeCart() {
        cartPanel.classList.remove("open");
    }

    function addProduct(product) {

        if (
            !product ||
            !product.id ||
            product.available !== true
        ) {
            return;
        }

        const price = Number(product.price);

        if (!Number.isFinite(price) || price < 0) {
            return;
        }

        const existing = cart.find(
            item => item.productId === product.id
        );

        if (existing) {
            existing.quantity += 1;
        } else {
            cart.push({
                productId: product.id,
                name: product.name || "منتج",
                price,
                quantity: 1
            });
        }

        renderCart();
    }

    function changeQuantity(productId, amount) {

        const item = cart.find(
            product => product.productId === productId
        );

        if (!item) return;

        item.quantity += amount;

        if (item.quantity <= 0) {
            cart = cart.filter(
                product => product.productId !== productId
            );
        }

        renderCart();
    }

    function renderCart() {

        if (!cartItems) return;

        cartItems.innerHTML = "";

        const count = cart.reduce(
            (sum, item) => sum + item.quantity,
            0
        );

        const total = getTotal();

        cartCount = count;

        cartButton.textContent =
            `🛒 السلة (${count})`;

        cartTotal.textContent =
            total.toLocaleString("ar-EG") + " جنيه";

        checkoutButton.disabled = cart.length === 0;

        if (cart.length === 0) {

            const empty = document.createElement("div");
            empty.className = "nx-cart-empty";
            empty.textContent = "السلة فارغة حالياً";

            cartItems.appendChild(empty);
            checkoutBox.classList.remove("open");

            return;
        }

        cart.forEach(item => {

            const row = document.createElement("div");
            row.className = "nx-cart-item";

            const details = document.createElement("div");

            const name = document.createElement("div");
            name.className = "nx-cart-item-name";
            name.textContent = item.name;

            const price = document.createElement("div");
            price.className = "nx-cart-item-price";

            price.textContent =
                (item.price * item.quantity)
                    .toLocaleString("ar-EG") + " جنيه";

            details.append(name, price);

            const controls = document.createElement("div");
            controls.className = "nx-cart-controls";

            const minus = document.createElement("button");
            minus.textContent = "−";

            minus.addEventListener("click", () => {
                changeQuantity(item.productId, -1);
            });

            const quantity = document.createElement("span");
            quantity.textContent = item.quantity;

            const plus = document.createElement("button");
            plus.textContent = "+";

            plus.addEventListener("click", () => {
                changeQuantity(item.productId, 1);
            });

            controls.append(minus, quantity, plus);
            row.append(details, controls);

            cartItems.appendChild(row);
        });
    }

    function getTotal() {
        return cart.reduce(
            (sum, item) => sum + item.price * item.quantity,
            0
        );
    }

    function showCheckoutMessage(message, type) {

        const box = checkoutBox.querySelector(
            ".nx-checkout-message"
        );

        if (!box) return;

        box.className =
            "nx-checkout-message " + type;

        box.textContent = message;
    }

    async function openCheckout() {

        if (cart.length === 0) return;

        checkoutBox.classList.add("open");

        checkoutBox.innerHTML = `
            <h3>بيانات إتمام الطلب</h3>

            <form id="nxCheckoutForm">

                <div class="nx-checkout-field">
                    <label for="nxCustomerName">اسم العميل *</label>
                    <input
                        id="nxCustomerName"
                        name="customerName"
                        type="text"
                        required
                        maxlength="100"
                        placeholder="اكتب الاسم بالكامل"
                    >
                </div>

                <div class="nx-checkout-field">
                    <label for="nxCustomerPhone">رقم الهاتف *</label>
                    <input
                        id="nxCustomerPhone"
                        name="phone"
                        type="tel"
                        required
                        maxlength="20"
                        placeholder="01xxxxxxxxx"
                    >
                </div>

                <div class="nx-checkout-field">
                    <label for="nxGovernorate">المحافظة *</label>
                    <select
                        id="nxGovernorate"
                        name="governorate"
                        required
                    >
                        <option value="">اختر المحافظة</option>
                    </select>
                </div>

                <div class="nx-checkout-field">
                    <label for="nxCustomerArea">المنطقة أو المركز</label>
                    <input
                        id="nxCustomerArea"
                        name="area"
                        type="text"
                        maxlength="150"
                        placeholder="المنطقة أو المركز"
                    >
                </div>

                <div class="nx-checkout-field">
                    <label for="nxCustomerAddress">العنوان بالتفصيل *</label>
                    <textarea
                        id="nxCustomerAddress"
                        name="address"
                        required
                        maxlength="500"
                        placeholder="اكتب العنوان بالتفصيل"
                    ></textarea>
                </div>

                <div class="nx-checkout-field">
                    <label for="nxCustomerNote">ملاحظات إضافية</label>
                    <textarea
                        id="nxCustomerNote"
                        name="note"
                        maxlength="500"
                        placeholder="أي تفاصيل إضافية (اختياري)"
                    ></textarea>
                </div>

                <div class="nx-shipping-row">
                    <span>الشحن</span>
                    <strong id="nxShippingPrice">اختر المحافظة</strong>
                </div>

                <div class="nx-checkout-total-row">
                    <span>الإجمالي شامل الشحن</span>
                    <strong id="nxFinalTotal">
                        ${getTotal().toLocaleString("ar-EG")} جنيه
                    </strong>
                </div>

                <div
                    class="nx-checkout-message"
                    id="nxCheckoutMessage"
                ></div>

                <button
                    type="submit"
                    class="nx-checkout-button"
                    id="nxSubmitOrder"
                >
                    تأكيد وإرسال الطلب
                </button>

            </form>
        `;

        const form = checkoutBox.querySelector(
            "#nxCheckoutForm"
        );

        const governorateSelect =
            checkoutBox.querySelector("#nxGovernorate");

        const shippingPrice =
            checkoutBox.querySelector("#nxShippingPrice");

        const finalTotal =
            checkoutBox.querySelector("#nxFinalTotal");

        const submitButton =
            checkoutBox.querySelector("#nxSubmitOrder");

        GOVERNORATES.forEach(governorate => {

            const option = document.createElement("option");

            option.value = governorate;
            option.textContent = governorate;

            governorateSelect.appendChild(option);
        });

        shippingRates = {};

        shippingPrice.textContent = "جارٍ تحميل أسعار الشحن...";

        submitButton.disabled = true;

        try {

            const slug = getStoreSlug();

            if (!slug) {
                throw new Error("رابط المتجر غير صحيح.");
            }

            const response = await fetch(
                `${API_URL}/store/${encodeURIComponent(slug)}`
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(
                    result.error || "تعذر تحميل بيانات المتجر."
                );
            }

            shippingRates =
                result.store?.shippingRates || {};

            shippingPrice.textContent =
                "اختر المحافظة";

            submitButton.disabled = false;

        } catch (error) {

            shippingPrice.textContent =
                "تعذر تحميل الشحن";

            showCheckoutMessage(
                error.message || "حدث خطأ أثناء تحميل بيانات المتجر.",
                "error"
            );

            return;
        }

        governorateSelect.addEventListener(
            "change",
            () => {

                const governorate = governorateSelect.value;

                if (
                    !governorate ||
                    !Object.prototype.hasOwnProperty.call(
                        shippingRates,
                        governorate
                    )
                ) {

                    selectedShipping = 0;

                    shippingPrice.textContent =
                        governorate
                            ? "الشحن غير متاح"
                            : "اختر المحافظة";

                    finalTotal.textContent =
                        getTotal().toLocaleString("ar-EG") +
                        " جنيه";

                    return;
                }

                const rate = Number(
                    shippingRates[governorate]
                );

                if (!Number.isFinite(rate) || rate < 0) {

                    selectedShipping = 0;
                    shippingPrice.textContent =
                        "سعر شحن غير صالح";

                    return;
                }

                selectedShipping = rate;

                shippingPrice.textContent =
                    rate.toLocaleString("ar-EG") + " جنيه";

                finalTotal.textContent =
                    (getTotal() + rate)
                        .toLocaleString("ar-EG") + " جنيه";
            }
        );

        form.addEventListener("submit", async event => {

            event.preventDefault();

            if (cart.length === 0) {
                showCheckoutMessage(
                    "السلة فارغة.",
                    "error"
                );
                return;
            }

            const formData = new FormData(form);

            const customerName =
                String(formData.get("customerName") || "").trim();

            const phone =
                String(formData.get("phone") || "").trim();

            const governorate =
                String(formData.get("governorate") || "").trim();

            const area =
                String(formData.get("area") || "").trim();

            const address =
                String(formData.get("address") || "").trim();

            const note =
                String(formData.get("note") || "").trim();

            if (
                !customerName ||
                !phone ||
                !governorate ||
                !address
            ) {

                showCheckoutMessage(
                    "من فضلك أكمل البيانات المطلوبة.",
                    "error"
                );

                return;
            }

            if (
                !Object.prototype.hasOwnProperty.call(
                    shippingRates,
                    governorate
                )
            ) {

                showCheckoutMessage(
                    "الشحن غير متاح لهذه المحافظة.",
                    "error"
                );

                return;
            }

            const rate = Number(shippingRates[governorate]);

            if (!Number.isFinite(rate) || rate < 0) {

                showCheckoutMessage(
                    "سعر الشحن لهذه المحافظة غير صالح.",
                    "error"
                );

                return;
            }

            submitButton.disabled = true;
            submitButton.textContent = "جارٍ إرسال الطلب...";

            try {

                const slug = getStoreSlug();

                const response = await fetch(
                    `${API_URL}/store/${encodeURIComponent(slug)}/orders`,
                    {
                        method: "POST",

                        headers: {
                            "Content-Type": "application/json"
                        },

                        body: JSON.stringify({
                            customerName,
                            phone,
                            governorate,
                            area,
                            address,
                            note,

                            items: cart.map(item => ({
                                productId: item.productId,
                                quantity: item.quantity
                            }))
                        })
                    }
                );

                const result = await response.json();

                if (!response.ok || result.success === false) {
                    throw new Error(
                        result.error ||
                        "تعذر إرسال الطلب. حاول مرة أخرى."
                    );
                }

                const orderId =
                    result.order?.id ||
                    result.orderId ||
                    result.id ||
                    "";

                cart = [];
                selectedShipping = 0;

                renderCart();

                checkoutBox.innerHTML = `
                    <div style="
                        text-align:center;
                        padding:20px 5px;
                        line-height:2;
                    ">
                        <h3 style="color:#e9ae36;">
                            تم إرسال طلبك بنجاح
                        </h3>

                        <p>
                            شكراً لطلبك من متجرنا.
                        </p>

                        ${
                            orderId
                                ? `<p style="color:#e9ae36;">
                                    رقم الطلب: ${escapeHTML(orderId)}
                                   </p>`
                                : ""
                        }

                        <p style="color:#9ba6ba;font-size:13px;">
                            سيتم مراجعة طلبك والتواصل معك.
                        </p>

                        <button
                            type="button"
                            class="nx-checkout-button"
                            id="nxFinishOrder"
                        >
                            تم
                        </button>
                    </div>
                `;

                checkoutBox.classList.add("open");

                checkoutBox.querySelector(
                    "#nxFinishOrder"
                ).addEventListener("click", closeCart);

            } catch (error) {

                showCheckoutMessage(
                    error.message ||
                    "حدث خطأ أثناء إرسال الطلب.",
                    "error"
                );

                submitButton.disabled = false;
                submitButton.textContent =
                    "تأكيد وإرسال الطلب";
            }
        });
    }

    function escapeHTML(value) {
        return String(value).replace(
            /[&<>"']/g,
            character => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;"
            })[character]
        );
    }

    window.NEXORA_CART = {
        add: addProduct,
        open: openCart,
        close: closeCart,
        getItems: () => cart.map(item => ({ ...item })),
        getTotal
    };

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            createCartUI
        );

    } else {

        createCartUI();
    }

})();
