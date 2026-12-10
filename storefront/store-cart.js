
/* =====================================
NEXORA CUSTOMER CART
VERSION 1.0.0
NX-CART-001
===================================== */

(() => {
    "use strict";

    let cart = [];
    let cartButton = null;
    let cartPanel = null;
    let cartItems = null;
    let cartTotal = null;
    let cartCount = null;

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
            max-height: 85vh;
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

        .nx-cart-remove {
            background: #542b35 !important;
            color: white !important;
        }

        .nx-cart-summary {
            margin-top: 20px;
            padding-top: 15px;
            border-top: 1px solid #283650;
        }

        .nx-cart-total {
            display: flex;
            justify-content: space-between;
            color: #e9ae36;
            font-weight: bold;
            font-size: 18px;
        }

        .nx-cart-empty {
            color: #9ba6ba;
            text-align: center;
            padding: 25px 5px;
        }

        .nx-add-button {
            width: 100%;
            margin-top: 12px;
            padding: 11px;
            border: 0;
            border-radius: 9px;
            background: #e9ae36;
            color: #070d1b;
            font-weight: bold;
            cursor: pointer;
        }

        .nx-add-button:disabled {
            background: #455066;
            color: #aaa;
            cursor: not-allowed;
        }
    `;

    document.head.appendChild(style);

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
        summary.appendChild(totalRow);

        content.append(header, cartItems, summary);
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

        const total = cart.reduce(
            (sum, item) => sum + item.price * item.quantity,
            0
        );

        cartCount = count;

        cartButton.textContent =
            `🛒 السلة (${count})`;

        cartTotal.textContent =
            total.toLocaleString("ar-EG") + " جنيه";

        if (cart.length === 0) {
            const empty = document.createElement("div");
            empty.className = "nx-cart-empty";
            empty.textContent = "السلة فارغة حالياً";
            cartItems.appendChild(empty);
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

    window.NEXORA_CART = {
        add: addProduct,
        open: openCart,
        close: closeCart,
        getItems: () => cart.map(item => ({ ...item })),
        getTotal: () => cart.reduce(
            (sum, item) => sum + item.price * item.quantity,
            0
        )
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
