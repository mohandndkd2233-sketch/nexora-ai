/* NEXORA CUSTOMER CART
   VERSION 2.1.0
   NX-CART-003
*/

(function () {
    "use strict";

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

    const state = {
        items: [],
        store: null,
        shippingRates: {},
        shippingAvailable: false,
        isLoading: false
    };

    function getStoreSlug() {
        const parts = location.pathname
            .split("/")
            .filter(Boolean);

        return parts[0] === "store"
            ? parts[1]
            : null;
    }

    function formatMoney(value) {
        return Number(value || 0).toLocaleString("ar-EG") + " جنيه";
    }

    async function loadShippingRates() {
        const slug = getStoreSlug();

        if (!slug) return false;

        try {
            const response = await fetch(
                `${API_URL}/store/${encodeURIComponent(slug)}`
            );

            if (!response.ok) {
                throw new Error("تعذر تحميل بيانات المتجر");
            }

            const result = await response.json();

            if (!result || !result.store) {
                throw new Error("بيانات المتجر غير مكتملة");
            }

            state.store = result.store;

            state.shippingRates =
                result.store.shippingRates || {};

            state.shippingAvailable =
                Object.keys(state.shippingRates).length > 0;

            return true;

        } catch (error) {
            console.error("Shipping loading error:", error);
            return false;
        }
    }

    function getShippingRate(governorate) {
        if (!governorate || !state.shippingAvailable) {
            return null;
        }

        const rate = state.shippingRates[governorate];

        if (
            rate === undefined ||
            rate === null ||
            rate === ""
        ) {
            return null;
        }

        const number = Number(rate);

        return Number.isFinite(number) && number >= 0
            ? number
            : null;
    }
        function getCartTotal() {
        return state.items.reduce((sum, item) => {
            return sum + (
                Number(item.price) *
                Number(item.quantity)
            );
        }, 0);
    }

    function add(product) {
        if (!product || !product.id) {
            return;
        }

        const existing = state.items.find(
            item => item.id === product.id
        );

        if (existing) {
            existing.quantity += 1;
        } else {
            state.items.push({
                id: product.id,
                name: product.name || "منتج",
                price: Number(product.price) || 0,
                image: product.images?.[0] || "",
                quantity: 1
            });
        }

        render();
        open();
    }

    function changeQuantity(id, amount) {
        const item = state.items.find(
            product => product.id === id
        );

        if (!item) return;

        item.quantity += amount;

        if (item.quantity <= 0) {
            state.items = state.items.filter(
                product => product.id !== id
            );
        }

        render();
    }

    function remove(id) {
        state.items = state.items.filter(
            item => item.id !== id
        );

        render();
    }

    function open() {
        const panel = document.getElementById("nexoraCartPanel");

        if (panel) panel.classList.add("active");
    }

    function close() {
        const panel = document.getElementById("nexoraCartPanel");

        if (panel) panel.classList.remove("active");
    }

    function createElement(tag, className, content) {
        const element = document.createElement(tag);

        if (className) element.className = className;
        if (content !== undefined) element.textContent = content;

        return element;
    }

    function renderItems(container) {
        container.innerHTML = "";

        state.items.forEach(item => {
            const row = createElement("div", "nexora-cart-item");

            const name = createElement("strong", "", item.name);
            const price = createElement(
                "div",
                "",
                formatMoney(item.price)
            );

            const controls = createElement("div", "nexora-cart-controls");

            const minus = createElement("button", "", "−");
            const quantity = createElement("span", "", String(item.quantity));
            const plus = createElement("button", "", "+");
            const removeButton = createElement("button", "", "حذف");

            minus.onclick = () => changeQuantity(item.id, -1);
            plus.onclick = () => changeQuantity(item.id, 1);
            removeButton.onclick = () => remove(item.id);

            controls.append(minus, quantity, plus, removeButton);

            row.append(name, price, controls);

            container.appendChild(row);
        });
    }

    function updateTotals() {
        const subtotal = getCartTotal();

        const governorate = document.getElementById(
            "nexoraCartGovernorate"
        );

        const shippingElement = document.getElementById(
            "nexoraCartShipping"
        );

        const totalElement = document.getElementById(
            "nexoraCartTotal"
        );

        const rate = getShippingRate(
            governorate?.value
        );

        if (shippingElement) {
            shippingElement.textContent =
                rate === null
                    ? "الشحن غير متاح"
                    : formatMoney(rate);
        }

        if (totalElement) {
            totalElement.textContent =
                formatMoney(subtotal + (rate ?? 0));
        }
    }
       function createCartUI() {
        if (document.getElementById("nexoraCartPanel")) return;

        const style = document.createElement("style");

        style.textContent = `
            #nexoraCartPanel {
                position:fixed; inset:0; z-index:99999;
                background:#070d1b; color:#fff;
                padding:18px; overflow-y:auto;
                display:none; direction:rtl;
            }
            #nexoraCartPanel.active { display:block; }
            #nexoraCartPanel input,
            #nexoraCartPanel select,
            #nexoraCartPanel textarea {
                display:block; width:100%; box-sizing:border-box;
                padding:12px; margin:8px 0 14px;
                border:1px solid #444; border-radius:9px;
                background:#111b2d; color:white;
            }
            #nexoraCartPanel button {
                padding:10px 14px; margin:5px;
                border:1px solid #e9ae36; border-radius:8px;
                background:#172238; color:#e9ae36;
            }
            #nexoraCartPanel .cart-submit {
                width:100%; background:#e9ae36;
                color:#070d1b; font-weight:bold;
            }
            #nexoraCartPanel .cart-section {
                margin:14px 0; padding:12px;
                border:1px solid #344056; border-radius:10px;
            }
        `;

        document.head.appendChild(style);

        const panel = createElement("div");
        panel.id = "nexoraCartPanel";

        panel.innerHTML = `
            <button id="nexoraCartClose">إغلاق ×</button>
            <h2>سلة المشتريات</h2>
            <div id="nexoraCartItems"></div>

            <div class="cart-section">
                <p>إجمالي المنتجات:
                    <strong id="nexoraCartSubtotal">0 جنيه</strong>
                </p>
            </div>

            <h3>بيانات إتمام الطلب</h3>

            <label>اسم العميل *</label>
            <input id="nxCustomerName" placeholder="اكتب الاسم بالكامل">

            <label>رقم الهاتف *</label>
            <input id="nxCustomerPhone" type="tel" placeholder="01xxxxxxxxx">

            <label>المحافظة *</label>
            <select id="nexoraCartGovernorate">
                <option value="">اختر المحافظة</option>
                ${GOVERNORATES.map(g =>
                    `<option value="${g}">${g}</option>`
                ).join("")}
            </select>

            <label>المنطقة أو المركز</label>
            <input id="nxCustomerArea" placeholder="المنطقة أو المركز">

            <label>العنوان بالتفصيل *</label>
            <textarea id="nxCustomerAddress" placeholder="اكتب العنوان بالتفصيل"></textarea>

            <label>ملاحظات إضافية</label>
            <textarea id="nxCustomerNote" placeholder="اختياري"></textarea>

            <div class="cart-section">
                <p>الشحن: <strong id="nexoraCartShipping">اختر المحافظة</strong></p>
                <p>الإجمالي شامل الشحن:
                    <strong id="nexoraCartTotal">0 جنيه</strong>
                </p>
            </div>

            <button class="cart-submit" id="nxSubmitOrder">
                تأكيد وإرسال الطلب
            </button>

            <p id="nxCartMessage"></p>
        `;

        document.body.appendChild(panel);

        document.getElementById("nexoraCartClose").onclick = close;

        document.getElementById(
            "nexoraCartGovernorate"
        ).onchange = updateTotals;

        document.getElementById(
            "nxSubmitOrder"
        ).onclick = submitOrder;
    }

    async function submitOrder() {
        if (state.isLoading) return;

        const name = document.getElementById("nxCustomerName").value.trim();
        const phone = document.getElementById("nxCustomerPhone").value.trim();
        const governorate = document.getElementById("nexoraCartGovernorate").value;
        const area = document.getElementById("nxCustomerArea").value.trim();
        const address = document.getElementById("nxCustomerAddress").value.trim();
        const note = document.getElementById("nxCustomerNote").value.trim();
        const message = document.getElementById("nxCartMessage");

        if (!state.items.length) {
            message.textContent = "السلة فارغة";
            return;
        }

        if (!name || !phone || !governorate || !address) {
            message.textContent = "من فضلك أكمل البيانات المطلوبة";
            return;
        }

        const shipping = getShippingRate(governorate);

        if (shipping === null) {
            message.textContent = "الشحن غير متاح لهذه المحافظة. راجع أسعار الشحن من المتجر.";
            return;
        }

        const slug = getStoreSlug();

        state.isLoading = true;
        message.textContent = "جاري إرسال الطلب...";

        const button = document.getElementById("nxSubmitOrder");
        button.disabled = true;

        try {
            const response = await fetch(
                `${API_URL}/store/${encodeURIComponent(slug)}/orders`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        name,
                        phone,
                        governorate,
                        area,
                        address,
                        note,
                        customer: {
                            name,
                            phone,
                            governorate,
                            area,
                            address,
                            note
                        },
                        items: state.items.map(item => ({
                            productId: item.id,
                            quantity: item.quantity
                        }))
                    })
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(result.error || "تعذر إرسال الطلب");
            }

            state.items = [];
            render();

            message.textContent =
                "تم إرسال طلبك بنجاح. رقم الطلب: " +
                (result.orderId || "");

        } catch (error) {
            message.textContent = error.message;
        } finally {
            state.isLoading = false;
            button.disabled = false;
        }
    }

    function render() {
        createCartUI();

        const container = document.getElementById("nexoraCartItems");

        renderItems(container);

        document.getElementById(
            "nexoraCartSubtotal"
        ).textContent = formatMoney(getCartTotal());

        updateTotals();
    }

    async function init() {
        await loadShippingRates();
        createCartUI();
        render();
    }

    window.NEXORA_CART = {
        add,
        open,
        close,
        render,
        refreshShipping: loadShippingRates
    };

    init();

})();
