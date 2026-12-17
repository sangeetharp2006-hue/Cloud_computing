function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
  updateCartBadge();
}

function updateCartBadge() {
  const count = state.cart.reduce((sum, item) => sum + item.quantity, 0);
  $("#cartCount").textContent = count;
  $("#drawerCount").textContent = `(${count})`;
}

function applyStoreConfig() {
  const cfg = state.storeConfig;
  $("#announcementText").textContent = cfg.announcement_text;
  $("#storePausedBadge").classList.toggle("hidden", cfg.store_open);
  $("#heroEtaNote").textContent = `Hand-selected produce and daily essentials delivered in ${cfg.default_eta || "30–45 mins"}.`;
  $("#cartDeliveryHint").textContent = `Free delivery on orders above ${money(cfg.free_delivery_threshold)}.`;
  renderCart();
}

function showUserSection(section) {
  state.activeSection = section;
  const isOrders = section === "orders";
  const isAccount = section === "account";
  const isStore = !isOrders && !isAccount;

  $("#storefrontView").classList.toggle("hidden", !isStore);
  $("#trackingView").classList.toggle("hidden", !isOrders);
  $("#accountView").classList.toggle("hidden", !isAccount);

  $$("[data-user-nav]").forEach((link) => {
    link.classList.toggle("active", link.dataset.userNav === section);
  });

  if (isOrders) {
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (typeof window.loadTrackingView === "function") window.loadTrackingView();
  } else {
    if (typeof window.stopTrackingAutoRefresh === "function") window.stopTrackingAutoRefresh();
    if (isAccount) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      populateAccountProfile();
    } else if (section === "shop" || section === "categories") {
      const target = document.getElementById(section);
      if (target) target.scrollIntoView({ behavior: "smooth" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }
}

function populateAccountProfile() {
  const u = state.currentUser;
  if (!u) return;
  $("#profileNameInput").value = u.name || "";
  $("#profileEmailInput").value = u.email || "";
  $("#profileJoinedInput").value = u.created_at ? new Date(u.created_at).toLocaleDateString() : "Active Member";
}

async function loadStoreConfig() {
  try {
    state.storeConfig = await api("/store-config");
    applyStoreConfig();
  } catch {
    applyStoreConfig();
  }
}

async function loadCatalog() {
  try {
    const [categories, products] = await Promise.all([api("/categories"), api("/products")]);
    state.categories = categories;
    state.products = products;
    renderCategories();
    applyFilters();
    renderCart();
  } catch (e) {
    $("#productGrid").innerHTML = `<div class="empty-state">${escapeHtml(e.message)}</div>`;
  }
}

function renderCategories() {
  const grid = $("#categoryGrid");
  const pills = $("#filterPills");

  if (!state.categories.length) {
    grid.innerHTML = '<div class="empty-state">No categories available.</div>';
    pills.innerHTML = '<button class="filter-pill selected" data-category="">All products</button>';
    return;
  }

  grid.innerHTML = state.categories.map((c) => `
    <button type="button" class="category-card ${state.activeCategory === c.slug ? "selected" : ""}" data-category="${escapeHtml(c.slug)}">
      <span class="category-emoji">${escapeHtml(c.icon || "🛒")}</span>
      <strong>${escapeHtml(c.name)}</strong>
      <small>${escapeHtml(c.description || "Fresh essentials")}</small>
      <span class="category-count">${c.product_count ?? 0} items</span>
    </button>
  `).join("");

  pills.innerHTML = [
    `<button type="button" class="filter-pill ${state.activeCategory === "" ? "selected" : ""}" data-category="">All products</button>`,
    ...state.categories.map((c) => `
      <button type="button" class="filter-pill ${state.activeCategory === c.slug ? "selected" : ""}" data-category="${escapeHtml(c.slug)}">
        ${escapeHtml(c.icon || "")} ${escapeHtml(c.name)}
      </button>
    `)
  ].join("");
}

function renderProducts(list) {
  const grid = $("#productGrid");
  $("#shopResultsMeta").textContent = `${list.length} item${list.length === 1 ? "" : "s"}`;

  if (!list.length) {
    grid.innerHTML = '<div class="empty-state">No products matched your search.</div>';
    return;
  }

  grid.innerHTML = list.map((p) => {
    const stock = Number(p.stock);
    const inCart = state.cart.find((i) => Number(i.id) === Number(p.id));
    const stockBadge = stock < 1
      ? '<span class="stock-badge out">Out of stock</span>'
      : stock <= 5
        ? `<span class="stock-badge low">Only ${stock} left</span>`
        : "";

    const actionHtml = stock < 1
      ? '<button class="add-btn" disabled>Out of stock</button>'
      : inCart
        ? `<div class="card-qty-stepper">
            <button type="button" data-card-qty="${p.id}" data-change="-1" aria-label="Decrease quantity">−</button>
            <b>${inCart.quantity}</b>
            <button type="button" data-card-qty="${p.id}" data-change="1" aria-label="Increase quantity">+</button>
          </div>`
        : `<button type="button" class="add-btn" data-add="${p.id}">Add to Cart</button>`;

    return `
      <article class="product-card ${stock < 1 ? "out-of-stock" : ""}">
        <div class="product-image">
          <img src="${escapeHtml(p.image_url || "")}" alt="${escapeHtml(p.name)}" loading="lazy"
            onerror="this.src='https://placehold.co/600x450/f2f6ed/1f6b45?text=Fresh+Grocery'">
          ${stockBadge}
        </div>
        <div class="product-info">
          <div class="product-category">${escapeHtml(p.category || "Grocery")}</div>
          <h3>${escapeHtml(p.name)}</h3>
          <p>${escapeHtml(p.description || "")}</p>
          <div class="product-bottom">
            <div class="price">${money(p.price)} <small>/ ${escapeHtml(p.unit)}</small></div>
            ${actionHtml}
          </div>
        </div>
      </article>`;
  }).join("");
}

function applyFilters() {
  const search = $("#searchInput").value.trim().toLowerCase();
  const sort = $("#sortSelect").value;
  const inStockOnly = $("#inStockOnly").checked;

  let list = state.products.filter((p) => {
    const matchCat = !state.activeCategory || p.category_slug === state.activeCategory;
    const matchSearch = !search || `${p.name} ${p.description} ${p.category || ""}`.toLowerCase().includes(search);
    const matchStock = !inStockOnly || Number(p.stock) > 0;
    return matchCat && matchSearch && matchStock;
  });

  if (sort === "price_asc") list = [...list].sort((a, b) => Number(a.price) - Number(b.price));
  else if (sort === "price_desc") list = [...list].sort((a, b) => Number(b.price) - Number(a.price));
  else if (sort === "name_asc") list = [...list].sort((a, b) => a.name.localeCompare(b.name));

  renderProducts(list);
}

function setCategory(category, scrollToShop = true) {
  state.activeCategory = category;
  renderCategories();
  applyFilters();
  if (scrollToShop) showUserSection("shop");
}

function addToCart(id) {
  const product = state.products.find((p) => Number(p.id) === Number(id));
  if (!product || Number(product.stock) < 1) return toast("This item is currently out of stock.");
  const existing = state.cart.find((i) => Number(i.id) === Number(id));
  if (existing) {
    if (existing.quantity >= Number(product.stock)) return toast("Available stock limit reached.");
    existing.quantity++;
  } else {
    state.cart.push({ id: Number(product.id), quantity: 1 });
  }
  saveCart();
  renderCart();
  applyFilters();
  toast(`${product.name} added to cart.`);
}

function changeQuantity(id, amount) {
  const item = state.cart.find((i) => Number(i.id) === Number(id));
  const product = state.products.find((p) => Number(p.id) === Number(id));
  if (!item) return;
  item.quantity += amount;
  if (item.quantity < 1) {
    state.cart = state.cart.filter((i) => Number(i.id) !== Number(id));
  } else if (product && item.quantity > Number(product.stock)) {
    item.quantity = Number(product.stock);
    toast("Available stock limit reached.");
  }
  saveCart();
  renderCart();
  applyFilters();
}

function renderCart() {
  updateCartBadge();
  const container = $("#cartItems");
  const cfg = state.storeConfig;

  if (!state.cart.length) {
    container.innerHTML = '<div class="empty-state">Your cart is empty.</div>';
  } else {
    container.innerHTML = state.cart.map((item) => {
      const p = state.products.find((x) => Number(x.id) === Number(item.id));
      if (!p) return "";
      return `
        <div class="cart-row">
          <img src="${escapeHtml(p.image_url || "")}" alt="" onerror="this.src='https://placehold.co/120x120/f2f6ed/1f6b45?text=Item'">
          <div>
            <h4>${escapeHtml(p.name)}</h4>
            <small>${money(p.price)} / ${escapeHtml(p.unit)}</small>
            <div class="qty-controls">
              <button type="button" data-qty="${p.id}" data-change="-1">−</button>
              <b>${item.quantity}</b>
              <button type="button" data-qty="${p.id}" data-change="1">+</button>
            </div>
          </div>
          <div style="text-align:right;">
            <strong>${money(Number(p.price) * item.quantity)}</strong><br>
            <button type="button" class="remove-btn" data-remove="${p.id}">Remove</button>
          </div>
        </div>`;
    }).join("");
  }

  const subtotal = state.cart.reduce((sum, item) => {
    const p = state.products.find((x) => Number(x.id) === Number(item.id));
    return sum + (p ? Number(p.price) * item.quantity : 0);
  }, 0);

  const threshold = Number(cfg.free_delivery_threshold ?? 500);
  const fee = Number(cfg.delivery_fee ?? 40);
  const delivery = subtotal === 0 || subtotal >= threshold ? 0 : fee;
  const remaining = Math.max(0, threshold - subtotal);
  const pct = threshold > 0 ? Math.min(100, Math.round((subtotal / threshold) * 100)) : 100;

  $("#freeDeliveryMeter").innerHTML = subtotal === 0
    ? `Free delivery on orders above <strong>${money(threshold)}</strong>.`
    : remaining > 0
      ? `Add <strong>${money(remaining)}</strong> more for <strong>FREE delivery</strong>.<div class="meter-track"><div class="meter-fill" style="width:${pct}%"></div></div>`
      : `You unlocked <strong>FREE delivery</strong>.<div class="meter-track"><div class="meter-fill" style="width:100%"></div></div>`;

  $("#cartSubtotal").textContent = money(subtotal);
  $("#cartDelivery").textContent = delivery === 0 ? "FREE" : money(delivery);
  $("#cartTotal").textContent = money(subtotal + delivery);
  $("#checkoutBtn").disabled = !state.cart.length || !cfg.store_open;
  $("#checkoutBtn").textContent = !cfg.store_open ? "Store currently paused" : "Proceed to Checkout →";
}

function openCart() {
  $("#cartDrawer").classList.add("open");
  $("#overlay").classList.add("show");
}

function closeCart() {
  $("#cartDrawer").classList.remove("open");
  $("#overlay").classList.remove("show");
}

function showCheckout() {
  if (!state.cart.length) return toast("Your cart is empty.");
  if (!state.storeConfig.store_open) return toast("Store is currently paused for new orders.");
  if (!state.currentUser) {
    window.location.replace("index.html");
    return;
  }

  const subtotal = state.cart.reduce((sum, item) => {
    const p = state.products.find((x) => Number(x.id) === Number(item.id));
    return sum + (p ? Number(p.price) * item.quantity : 0);
  }, 0);
  const threshold = Number(state.storeConfig.free_delivery_threshold ?? 500);
  const fee = Number(state.storeConfig.delivery_fee ?? 40);
  const delivery = subtotal >= threshold ? 0 : fee;

  openModal(`
    <div class="modal-head">
      <div>
        <div class="eyebrow">CHECKOUT</div>
        <h2>Delivery Details</h2>
      </div>
      <button class="close-btn" type="button" id="checkoutCloseBtn">×</button>
    </div>
    <p class="muted">Estimated arrival: <strong>${escapeHtml(state.storeConfig.default_eta || "30–45 mins")}</strong></p>
    <form class="modal-form" id="checkoutForm">
      <div class="form-grid-2">
        <label>Full name<input name="customerName" required value="${escapeHtml(state.currentUser.name)}"></label>
        <label>Phone number<input name="phone" required pattern="[0-9+() -]{7,20}" placeholder="Contact number"></label>
      </div>
      <label>Delivery address<textarea name="address" required placeholder="House no., street, landmark"></textarea></label>
      <div class="form-grid-2">
        <label>City<input name="city" required placeholder="City"></label>
        <label>PIN / Postal code<input name="postalCode" required pattern="[0-9A-Za-z -]{4,10}" placeholder="Postal code"></label>
      </div>
      <label>Delivery notes (optional)<input name="deliveryNotes" placeholder="Gate code or instructions"></label>
      <div class="checkout-total">
        <span>Total · Cash on Delivery</span>
        <strong>${money(subtotal + delivery)}</strong>
      </div>
      <small class="muted">Items: ${state.cart.reduce((s, i) => s + i.quantity, 0)} · Delivery: ${delivery ? money(delivery) : "FREE"}</small>
      <button class="btn btn-primary full" type="submit">Place Order →</button>
    </form>`);

  $("#checkoutCloseBtn").addEventListener("click", closeModal);
  $("#checkoutForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget).entries());
    const button = e.currentTarget.querySelector("button[type=submit]");
    button.disabled = true;
    button.textContent = "Placing order...";
    try {
      const result = await api("/orders", {
        method: "POST",
        body: JSON.stringify({ ...form, items: state.cart })
      });
      state.cart = [];
      saveCart();
      renderCart();
      closeModal();
      closeCart();

      const ord = result.order;
      openModal(`
        <div class="eyebrow">ORDER CONFIRMED</div>
        <h2>Order Placed</h2>
        <div class="checkout-total"><span>Order number</span><strong>#${ord.id}</strong></div>
        <div class="checkout-total"><span>Tracking code</span><strong>${escapeHtml(ord.tracking_code || "")}</strong></div>
        <div class="checkout-total"><span>Amount on delivery</span><strong>${money(ord.total)}</strong></div>
        <div style="display:grid;gap:10px;margin-top:16px;">
          <button class="btn btn-primary full" type="button" id="trackPlacedOrderBtn" style="margin:0;">Track Order →</button>
          <button class="btn btn-outline full" type="button" id="doneBtn" style="margin:0;">Continue Shopping</button>
        </div>`);

      $("#trackPlacedOrderBtn").addEventListener("click", () => {
        closeModal();
        showUserSection("orders");
        if (typeof window.loadTrackingView === "function") window.loadTrackingView(ord.id);
      });
      $("#doneBtn").addEventListener("click", closeModal);
      await loadCatalog();
      if (typeof window.refreshActiveDeliveryBadge === "function") {
        window.refreshActiveDeliveryBadge();
      }
    } catch (err) {
      toast(err.message);
      button.disabled = false;
      button.textContent = "Place Order →";
    }
  });
}

// ---------- User Navigation & Events ----------
$$("[data-user-nav]").forEach((link) => {
  link.addEventListener("click", (e) => {
    e.preventDefault();
    $("#mainNav").classList.remove("open");
    showUserSection(link.dataset.userNav);
  });
});

$("#brandHomeLink").addEventListener("click", (e) => {
  e.preventDefault();
  showUserSection("home");
});

$("#accountBackBtn").addEventListener("click", () => showUserSection("shop"));
$("#accountOrdersShortcut").addEventListener("click", () => showUserSection("orders"));

$("#userLogoutBtn").addEventListener("click", () => {
  clearSession();
  window.location.replace("index.html");
});

$("#profileUpdateForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#profileNameInput").value.trim();
  try {
    const res = await api("/auth/me", { method: "PUT", body: JSON.stringify({ name }) });
    setSession(res.user, state.token);
    toast(res.message);
  } catch (err) {
    toast(err.message);
  }
});

$("#passwordChangeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(e.currentTarget).entries());
  try {
    const res = await api("/auth/password", { method: "PUT", body: JSON.stringify(payload) });
    toast(res.message);
    e.currentTarget.reset();
  } catch (err) {
    toast(err.message);
  }
});

$("#productGrid").addEventListener("click", (e) => {
  const addBtn = e.target.closest("[data-add]");
  if (addBtn) {
    addToCart(addBtn.dataset.add);
    return;
  }
  const qtyBtn = e.target.closest("[data-card-qty]");
  if (qtyBtn) {
    changeQuantity(qtyBtn.dataset.cardQty, Number(qtyBtn.dataset.change));
  }
});

$("#cartItems").addEventListener("click", (e) => {
  const q = e.target.closest("[data-qty]");
  const r = e.target.closest("[data-remove]");
  if (q) changeQuantity(q.dataset.qty, Number(q.dataset.change));
  if (r) {
    state.cart = state.cart.filter((i) => Number(i.id) !== Number(r.dataset.remove));
    saveCart();
    renderCart();
    applyFilters();
  }
});

$("#filterPills").addEventListener("click", (e) => {
  const b = e.target.closest("[data-category]");
  if (b) setCategory(b.dataset.category, false);
});

$("#categoryGrid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-category]");
  if (b) setCategory(b.dataset.category, true);
});

$("#searchInput").addEventListener("input", applyFilters);
$("#sortSelect").addEventListener("change", applyFilters);
$("#inStockOnly").addEventListener("change", applyFilters);
$("#cartOpen").addEventListener("click", openCart);
$("#cartClose").addEventListener("click", closeCart);
$("#overlay").addEventListener("click", closeCart);
$("#checkoutBtn").addEventListener("click", showCheckout);
$("#modalBackdrop").addEventListener("click", (e) => {
  if (e.target === $("#modalBackdrop")) closeModal();
});
$("#menuBtn").addEventListener("click", () => $("#mainNav").classList.toggle("open"));

$("#year").textContent = new Date().getFullYear();

window.loadCatalog = loadCatalog;
window.applyStoreConfig = applyStoreConfig;
window.showUserSection = showUserSection;

(async function initUserDashboard() {
  const user = await requireSession("user");
  if (!user) return;
  updateCartBadge();
  await Promise.all([loadStoreConfig(), loadCatalog()]);
  if (typeof window.refreshActiveDeliveryBadge === "function") {
    window.refreshActiveDeliveryBadge();
  }
  if (window.location.hash === "#orders") showUserSection("orders");
  else if (window.location.hash === "#account") showUserSection("account");
})();
