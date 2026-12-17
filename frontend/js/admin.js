const adminState = {
  tab: "overview",
  overview: null,
  orders: [],
  products: [],
  categories: [],
  users: [],
  settings: null,
  orderFilterStatus: "All",
  orderSearch: "",
  productSearch: "",
  productCategory: "",
  stockSearch: "",
  stockFilter: "all"
};

const NEXT_STATUS_ACTION = {
  Placed: { next: "Confirmed", label: "Confirm" },
  Confirmed: { next: "Packed", label: "Mark Packed" },
  Packed: { next: "Out for Delivery", label: "Out for Delivery" },
  "Out for Delivery": { next: "Delivered", label: "Mark Delivered" }
};

async function loadAdminConsole() {
  if (state.currentUser?.role !== "admin") return;
  try {
    const [overview, categories, products, orders, users] = await Promise.all([
      api("/admin/overview"),
      api("/admin/categories"),
      api("/admin/products"),
      api("/admin/orders"),
      api("/admin/users")
    ]);
    adminState.overview = overview;
    adminState.categories = categories;
    adminState.products = products;
    adminState.orders = orders;
    adminState.users = users;
    adminState.settings = overview.settings;

    const pendingCount = Number(overview.kpis.pending_dispatch || 0) + Number(overview.kpis.out_for_delivery || 0);
    const ordersBadge = $("#adminOrdersBadge");
    if (pendingCount > 0) {
      ordersBadge.textContent = pendingCount;
      ordersBadge.classList.remove("hidden");
    } else {
      ordersBadge.classList.add("hidden");
    }

    const lowStockTotal = Number(overview.kpis.low_stock_count || 0) + Number(overview.kpis.out_of_stock_count || 0);
    const stockBadge = $("#adminLowStockBadge");
    if (lowStockTotal > 0) {
      stockBadge.textContent = lowStockTotal;
      stockBadge.classList.remove("hidden");
    } else {
      stockBadge.classList.add("hidden");
    }

    const statusBadge = $("#adminStoreStatusBadge");
    if (overview.settings?.store_open) {
      statusBadge.textContent = "Store Open";
      statusBadge.classList.remove("paused");
    } else {
      statusBadge.textContent = "Store Paused";
      statusBadge.classList.add("paused");
    }

    renderAdminTab();
  } catch (e) {
    toast(e.message);
  }
}

function renderAdminTab() {
  $$(".admin-tab").forEach((b) => b.classList.toggle("active", b.dataset.adminTab === adminState.tab));
  const container = $("#adminTabContent");
  if (!adminState.overview) {
    container.innerHTML = '<div class="loading">Loading dashboard data...</div>';
    return;
  }

  if (adminState.tab === "overview") renderAdminOverview(container);
  else if (adminState.tab === "products") renderAdminProducts(container);
  else if (adminState.tab === "categories") renderAdminCategories(container);
  else if (adminState.tab === "orders") renderAdminOrders(container);
  else if (adminState.tab === "users") renderAdminUsers(container);
  else if (adminState.tab === "stock") renderAdminStock(container);
}

function renderAdminOverview(container) {
  const k = adminState.overview.kpis;
  const queue = adminState.overview.active_dispatch_queue || [];
  const s = adminState.settings || state.storeConfig;

  container.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <span>Total Revenue</span>
        <strong>${money(k.total_revenue)}</strong>
        <small>Across ${k.total_orders} orders</small>
      </div>
      <div class="kpi-card">
        <span>Pending Dispatch</span>
        <strong>${k.pending_dispatch}</strong>
        <small>${k.today_orders} orders today</small>
      </div>
      <div class="kpi-card">
        <span>Out for Delivery</span>
        <strong>${k.out_for_delivery}</strong>
        <small>${k.delivered_orders} delivered</small>
      </div>
      <div class="kpi-card">
        <span>Products &amp; Categories</span>
        <strong>${k.active_products} / ${k.total_products}</strong>
        <small>${k.total_categories} categories</small>
      </div>
      <div class="kpi-card">
        <span>Stock Alerts</span>
        <strong>${Number(k.low_stock_count) + Number(k.out_of_stock_count)}</strong>
        <small>${k.low_stock_count} low · ${k.out_of_stock_count} out of stock</small>
      </div>
    </div>

    <div class="admin-split-grid">
      <div class="admin-panel">
        <div class="admin-panel-head">
          <h3>Active Order Queue</h3>
          <button class="btn btn-outline btn-xs" type="button" data-go-tab="orders">Manage Orders →</button>
        </div>
        ${queue.length ? queue.map((o) => {
          const next = NEXT_STATUS_ACTION[o.status];
          return `
            <div class="queue-card">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong>#${o.id}</strong>
                  <span class="muted" style="font-size:11.5px;">${escapeHtml(o.tracking_code || "")}</span>
                  ${statusPill(o.status)}
                </div>
                <div style="font-size:12.5px;margin-top:5px;">
                  <strong>${escapeHtml(o.customer_name)}</strong> · ${escapeHtml(o.city)} · ${money(o.total)}
                </div>
                <div class="muted" style="font-size:11.5px;margin-top:2px;">
                  ${o.items.map((i) => `${escapeHtml(i.product_name)} ×${i.quantity}`).join(", ")}
                </div>
              </div>
              <div class="action-row">
                ${next ? `<button class="btn btn-primary btn-xs" type="button" data-quick-advance="${o.id}" data-next-status="${next.next}">${next.label}</button>` : ""}
                <button class="btn btn-outline btn-xs" type="button" data-open-dispatch="${o.id}">Dispatch</button>
              </div>
            </div>`;
        }).join("") : '<p class="muted">No active orders waiting for dispatch.</p>'}
      </div>

      <div class="admin-panel">
        <div class="admin-panel-head">
          <h3>Store Operations Settings</h3>
        </div>
        <form id="storeSettingsForm" class="modal-form" style="margin-top:0;">
          <label class="checkbox-row">
            <input type="checkbox" name="store_open" ${s.store_open ? "checked" : ""}>
            <span>Accepting Customer Orders (Store Open)</span>
          </label>
          <label>Announcement Banner Text
            <input name="announcement_text" required value="${escapeHtml(s.announcement_text)}">
          </label>
          <div class="form-grid-2">
            <label>Delivery Fee (₹)
              <input type="number" step="0.01" min="0" name="delivery_fee" required value="${Number(s.delivery_fee)}">
            </label>
            <label>Free Delivery Threshold (₹)
              <input type="number" step="0.01" min="0" name="free_delivery_threshold" required value="${Number(s.free_delivery_threshold)}">
            </label>
          </div>
          <label>Default Delivery ETA
            <input name="default_eta" required value="${escapeHtml(s.default_eta || "30–45 mins")}" placeholder="30–45 mins">
          </label>
          <button class="btn btn-primary full" type="submit">Save Store Settings</button>
        </form>
      </div>
    </div>`;
}

function renderAdminProducts(container) {
  const q = adminState.productSearch.trim().toLowerCase();
  const filtered = adminState.products.filter((p) => {
    const matchCat = !adminState.productCategory || String(p.category_id || "") === adminState.productCategory;
    const matchSearch = !q || `${p.name} ${p.description} ${p.category || ""}`.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  container.innerHTML = `
    <div class="admin-panel">
      <div class="admin-toolbar">
        <div class="admin-filters">
          <input class="admin-input" id="adminProductSearch" type="search" placeholder="Search products..." value="${escapeHtml(adminState.productSearch)}">
          <select class="admin-select" id="adminProductCategory">
            <option value="">All Categories</option>
            ${adminState.categories.map((c) => `<option value="${c.id}" ${adminState.productCategory === String(c.id) ? "selected" : ""}>${escapeHtml(c.icon || "")} ${escapeHtml(c.name)}</option>`).join("")}
          </select>
        </div>
        <button class="btn btn-primary btn-sm" id="addProductBtn" type="button">+ Add Product</button>
      </div>

      <div class="table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Category</th>
              <th>Price &amp; Unit</th>
              <th>Stock</th>
              <th>Visibility</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length ? filtered.map((p) => `
              <tr>
                <td>
                  <div class="item-cell">
                    <img src="${escapeHtml(p.image_url || "")}" alt="" onerror="this.src='https://placehold.co/100x100/f2f6ed/1f6b45?text=Item'">
                    <div>
                      <strong>${escapeHtml(p.name)}</strong>
                      <div class="muted" style="font-size:11px;max-width:260px;">${escapeHtml(p.description || "")}</div>
                    </div>
                  </div>
                </td>
                <td>${escapeHtml(p.category || "Uncategorized")}</td>
                <td><strong>${money(p.price)}</strong> <span class="muted">/ ${escapeHtml(p.unit)}</span></td>
                <td><strong>${p.stock}</strong></td>
                <td>
                  <button type="button" class="status-pill ${p.is_active ? "status-delivered" : "status-cancelled"}" data-toggle-product="${p.id}" data-active="${!p.is_active}" style="border:0;cursor:pointer;">
                    ${p.is_active ? "Active" : "Hidden"}
                  </button>
                </td>
                <td>
                  <div class="action-row">
                    <button class="btn btn-outline btn-xs" type="button" data-edit-product="${p.id}">Edit</button>
                    <button class="btn btn-danger btn-xs" type="button" data-delete-product="${p.id}">Delete</button>
                  </div>
                </td>
              </tr>
            `).join("") : '<tr><td colspan="6" class="empty-state">No products found.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderAdminCategories(container) {
  container.innerHTML = `
    <div class="admin-panel">
      <div class="admin-panel-head">
        <h3>Manage Categories</h3>
        <button class="btn btn-primary btn-sm" id="addCategoryBtn" type="button">+ Add Category</button>
      </div>

      <div class="admin-cat-grid">
        ${adminState.categories.map((c) => `
          <div class="admin-cat-card">
            <div class="admin-cat-top">
              <div class="admin-cat-title">
                <div class="admin-cat-icon">${escapeHtml(c.icon || "🛒")}</div>
                <div>
                  <strong>${escapeHtml(c.name)}</strong>
                  <div class="muted" style="font-size:11px;">/${escapeHtml(c.slug)} · Order ${c.sort_order}</div>
                </div>
              </div>
              <span class="status-pill ${c.is_active ? "status-delivered" : "status-cancelled"}">${c.is_active ? "Active" : "Hidden"}</span>
            </div>
            <p class="muted" style="margin:0;font-size:12px;min-height:32px;">${escapeHtml(c.description || "No description")}</p>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:8px;border-top:1px solid var(--line);">
              <strong style="font-size:12px;color:var(--green);">${c.product_count} item${c.product_count === 1 ? "" : "s"}</strong>
              <div class="action-row">
                <button class="btn btn-outline btn-xs" type="button" data-edit-category="${c.id}">Edit</button>
                <button class="btn btn-danger btn-xs" type="button" data-delete-category="${c.id}">Delete</button>
              </div>
            </div>
          </div>
        `).join("")}
      </div>
    </div>`;
}

function renderAdminOrders(container) {
  const statuses = ["All", "Placed", "Confirmed", "Packed", "Out for Delivery", "Delivered", "Cancelled"];
  const counts = { All: adminState.orders.length };
  for (const s of statuses.slice(1)) {
    counts[s] = adminState.orders.filter((o) => o.status === s).length;
  }

  const q = adminState.orderSearch.trim().toLowerCase();
  const filtered = adminState.orders.filter((o) => {
    const matchStatus = adminState.orderFilterStatus === "All" || o.status === adminState.orderFilterStatus;
    const matchSearch = !q || `${o.id} ${o.tracking_code || ""} ${o.customer_name} ${o.phone} ${o.city}`.toLowerCase().includes(q);
    return matchStatus && matchSearch;
  });

  container.innerHTML = `
    <div class="admin-panel">
      <div class="admin-toolbar">
        <div class="filter-pills">
          ${statuses.map((s) => `
            <button type="button" class="filter-pill ${adminState.orderFilterStatus === s ? "selected" : ""}" data-order-status="${s}">
              ${s} (${counts[s] || 0})
            </button>
          `).join("")}
        </div>
        <input class="admin-input" id="adminOrderSearch" type="search" placeholder="Search order #, tracking, customer..." value="${escapeHtml(adminState.orderSearch)}" style="min-width:250px;">
      </div>

      <div class="table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Order &amp; Tracking</th>
              <th>Customer &amp; Address</th>
              <th>Items</th>
              <th>Total</th>
              <th>Status</th>
              <th>Rider &amp; ETA</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length ? filtered.map((o) => {
              const next = NEXT_STATUS_ACTION[o.status];
              return `
                <tr>
                  <td>
                    <strong>#${o.id}</strong>
                    <div class="muted" style="font-size:11px;">${escapeHtml(o.tracking_code || "")}</div>
                    <div class="muted" style="font-size:10.5px;">${new Date(o.created_at).toLocaleString()}</div>
                  </td>
                  <td>
                    <strong>${escapeHtml(o.customer_name)}</strong>
                    <div class="muted" style="font-size:11px;">${escapeHtml(o.phone)}</div>
                    <div class="muted" style="font-size:11px;">${escapeHtml(o.address)}, ${escapeHtml(o.city)} ${escapeHtml(o.postal_code)}</div>
                  </td>
                  <td style="max-width:220px;">
                    ${o.items.map((i) => `${escapeHtml(i.product_name)} ×${i.quantity}`).join("<br>")}
                  </td>
                  <td><strong>${money(o.total)}</strong><div class="muted" style="font-size:10.5px;">${escapeHtml(o.payment_method)}</div></td>
                  <td>${statusPill(o.status)}</td>
                  <td>
                    <div>${o.courier_name ? escapeHtml(o.courier_name) : '<span class="muted">Unassigned</span>'}</div>
                    <div class="muted" style="font-size:11px;">${escapeHtml(o.courier_phone || "")}</div>
                    <div class="muted" style="font-size:11px;">ETA: ${escapeHtml(o.estimated_delivery || "—")}</div>
                  </td>
                  <td>
                    <div class="action-row">
                      ${next ? `<button class="btn btn-primary btn-xs" type="button" data-quick-advance="${o.id}" data-next-status="${next.next}">${next.label}</button>` : ""}
                      <button class="btn btn-outline btn-xs" type="button" data-open-dispatch="${o.id}">Manage</button>
                    </div>
                  </td>
                </tr>`;
            }).join("") : '<tr><td colspan="7" class="empty-state">No orders matched your filter.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderAdminUsers(container) {
  container.innerHTML = `
    <div class="admin-panel">
      <div class="admin-panel-head">
        <h3>Manage Users</h3>
        <span class="muted" style="font-size:12px;">${adminState.users.length} registered accounts</span>
      </div>
      <div class="table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Name &amp; Email</th>
              <th>Joined</th>
              <th>Orders</th>
              <th>Total Spent</th>
              <th>Role</th>
              <th>Access Control</th>
            </tr>
          </thead>
          <tbody>
            ${adminState.users.map((u) => {
              const isSelf = Number(u.id) === Number(state.currentUser.id);
              return `
                <tr>
                  <td>
                    <strong>${escapeHtml(u.name)}</strong>
                    <div class="muted" style="font-size:11px;">${escapeHtml(u.email)}</div>
                  </td>
                  <td>${new Date(u.created_at).toLocaleDateString()}</td>
                  <td>${u.order_count}</td>
                  <td><strong>${money(u.total_spent)}</strong></td>
                  <td><span class="role-pill ${u.role === "admin" ? "admin" : "user"}">${escapeHtml(u.role)}</span></td>
                  <td>
                    ${isSelf ? '<span class="muted" style="font-size:11.5px;">Current admin</span>' : `
                      <button type="button" class="btn btn-outline btn-xs" data-toggle-role="${u.id}" data-next-role="${u.role === "admin" ? "user" : "admin"}">
                        ${u.role === "admin" ? "Demote to User" : "Promote to Admin"}
                      </button>`}
                  </td>
                </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderAdminStock(container) {
  const q = adminState.stockSearch.trim().toLowerCase();
  const filtered = adminState.products.filter((p) => {
    const matchSearch = !q || `${p.name} ${p.category || ""}`.toLowerCase().includes(q);
    let matchFilter = true;
    if (adminState.stockFilter === "low") matchFilter = p.stock > 0 && p.stock <= 5;
    else if (adminState.stockFilter === "out") matchFilter = Number(p.stock) === 0;
    else if (adminState.stockFilter === "healthy") matchFilter = Number(p.stock) > 5;
    return matchSearch && matchFilter;
  });

  const outCount = adminState.products.filter((p) => Number(p.stock) === 0).length;
  const lowCount = adminState.products.filter((p) => p.stock > 0 && p.stock <= 5).length;

  container.innerHTML = `
    <div class="admin-panel">
      <div class="admin-toolbar">
        <div class="admin-filters">
          <div class="filter-pills">
            <button type="button" class="filter-pill ${adminState.stockFilter === "all" ? "selected" : ""}" data-stock-filter="all">All (${adminState.products.length})</button>
            <button type="button" class="filter-pill ${adminState.stockFilter === "low" ? "selected" : ""}" data-stock-filter="low">Low Stock (${lowCount})</button>
            <button type="button" class="filter-pill ${adminState.stockFilter === "out" ? "selected" : ""}" data-stock-filter="out">Out of Stock (${outCount})</button>
            <button type="button" class="filter-pill ${adminState.stockFilter === "healthy" ? "selected" : ""}" data-stock-filter="healthy">In Stock (&gt;5)</button>
          </div>
          <input class="admin-input" id="adminStockSearch" type="search" placeholder="Filter items by name or category..." value="${escapeHtml(adminState.stockSearch)}">
        </div>
      </div>

      <div class="table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Category</th>
              <th>Status</th>
              <th>Quick Adjust</th>
              <th>Set Exact Stock</th>
              <th>Visibility</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length ? filtered.map((p) => {
              const s = Number(p.stock);
              const pill = s === 0
                ? '<span class="status-pill status-cancelled">Out of Stock</span>'
                : s <= 5
                  ? `<span class="status-pill status-out-for-delivery">Low (${s})</span>`
                  : `<span class="status-pill status-delivered">In Stock (${s})</span>`;
              return `
                <tr>
                  <td>
                    <div class="item-cell">
                      <img src="${escapeHtml(p.image_url || "")}" alt="" onerror="this.src='https://placehold.co/100x100/f2f6ed/1f6b45?text=Item'">
                      <div>
                        <strong>${escapeHtml(p.name)}</strong>
                        <div class="muted" style="font-size:11px;">${money(p.price)} / ${escapeHtml(p.unit)}</div>
                      </div>
                    </div>
                  </td>
                  <td>${escapeHtml(p.category || "Uncategorized")}</td>
                  <td>${pill}</td>
                  <td>
                    <div class="stock-inline">
                      <button type="button" data-stock-delta="${p.id}" data-delta="-1">−</button>
                      <span>${s}</span>
                      <button type="button" data-stock-delta="${p.id}" data-delta="1">+</button>
                      <button type="button" data-stock-delta="${p.id}" data-delta="10">+10</button>
                    </div>
                  </td>
                  <td>
                    <form class="inline-stock-form" data-set-stock-form="${p.id}">
                      <input type="number" min="0" step="1" name="stock" value="${s}" class="admin-input" style="width:82px;padding:6px 8px;">
                      <button type="submit" class="btn btn-outline btn-xs">Update</button>
                    </form>
                  </td>
                  <td>
                    <button type="button" class="status-pill ${p.is_active ? "status-delivered" : "status-cancelled"}" data-toggle-product="${p.id}" data-active="${!p.is_active}" style="border:0;cursor:pointer;">
                      ${p.is_active ? "Active" : "Hidden"}
                    </button>
                  </td>
                </tr>`;
            }).join("") : '<tr><td colspan="6" class="empty-state">No inventory items matched.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
}

function openProductModal(product = null) {
  const isEdit = Boolean(product);
  openModal(`
    <div class="modal-head">
      <div>
        <div class="eyebrow">PRODUCT CATALOG</div>
        <h2>${isEdit ? "Edit Product" : "Add Product"}</h2>
      </div>
      <button class="close-btn" type="button" id="modalCloseX">×</button>
    </div>
    <form class="modal-form" id="productForm">
      <label>Product Name
        <input name="name" required maxlength="140" value="${escapeHtml(product?.name || "")}" placeholder="e.g. Organic Hass Avocados">
      </label>
      <div class="form-grid-2">
        <label>Category
          <select name="category_id">
            <option value="">Uncategorized</option>
            ${adminState.categories.map((c) => `<option value="${c.id}" ${Number(product?.category_id) === Number(c.id) ? "selected" : ""}>${escapeHtml(c.icon || "")} ${escapeHtml(c.name)}</option>`).join("")}
          </select>
        </label>
        <label>Unit / Pack Size
          <input name="unit" required maxlength="30" value="${escapeHtml(product?.unit || "1 kg")}" placeholder="1 kg, 500 ml">
        </label>
      </div>
      <div class="form-grid-2">
        <label>Price (₹)
          <input type="number" step="0.01" min="0" name="price" required value="${product ? Number(product.price) : ""}" placeholder="0.00">
        </label>
        <label>Stock Quantity
          <input type="number" step="1" min="0" name="stock" required value="${product ? Number(product.stock) : 25}">
        </label>
      </div>
      <label>Description
        <textarea name="description" placeholder="Short product description...">${escapeHtml(product?.description || "")}</textarea>
      </label>
      <label>Image URL
        <input name="image_url" id="productImgInput" value="${escapeHtml(product?.image_url || "")}" placeholder="https://images.unsplash.com/...">
      </label>
      <div class="img-preview-box">
        <img id="productImgPreview" src="${escapeHtml(product?.image_url || "https://placehold.co/120x120/f2f6ed/1f6b45?text=Preview")}" alt="Preview" onerror="this.src='https://placehold.co/120x120/f2f6ed/1f6b45?text=Preview'">
        <span class="muted" style="font-size:11.5px;">Product card image preview</span>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" name="is_active" ${product ? (product.is_active ? "checked" : "") : "checked"}>
        <span>Visible to customers</span>
      </label>
      <button class="btn btn-primary full" type="submit">${isEdit ? "Save Product" : "Create Product"}</button>
    </form>`);

  $("#modalCloseX").addEventListener("click", closeModal);
  $("#productImgInput").addEventListener("input", (e) => {
    $("#productImgPreview").src = e.target.value.trim() || "https://placehold.co/120x120/f2f6ed/1f6b45?text=Preview";
  });

  $("#productForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const payload = {
      name: fd.get("name"),
      category_id: fd.get("category_id") || null,
      unit: fd.get("unit"),
      price: Number(fd.get("price")),
      stock: Number(fd.get("stock")),
      description: fd.get("description"),
      image_url: fd.get("image_url"),
      is_active: fd.get("is_active") === "on"
    };
    try {
      if (isEdit) {
        await api(`/admin/products/${product.id}`, { method: "PUT", body: JSON.stringify(payload) });
        toast("Product updated.");
      } else {
        await api("/admin/products", { method: "POST", body: JSON.stringify(payload) });
        toast("Product added.");
      }
      closeModal();
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
  });
}

function openCategoryModal(category = null) {
  const isEdit = Boolean(category);
  openModal(`
    <div class="modal-head">
      <div>
        <div class="eyebrow">CATEGORY MANAGER</div>
        <h2>${isEdit ? "Edit Category" : "Add Category"}</h2>
      </div>
      <button class="close-btn" type="button" id="modalCloseX">×</button>
    </div>
    <form class="modal-form" id="categoryForm">
      <div class="form-grid-2">
        <label>Category Name
          <input name="name" required maxlength="80" value="${escapeHtml(category?.name || "")}" placeholder="e.g. Organic Greens">
        </label>
        <label>Icon
          <input name="icon" maxlength="20" value="${escapeHtml(category?.icon || "🥬")}" placeholder="🥬">
        </label>
      </div>
      <div class="form-grid-2">
        <label>Slug (optional)
          <input name="slug" maxlength="90" value="${escapeHtml(category?.slug || "")}" placeholder="auto-generated">
        </label>
        <label>Sort Order
          <input type="number" name="sort_order" value="${category ? Number(category.sort_order) : 0}">
        </label>
      </div>
      <label>Description
        <input name="description" value="${escapeHtml(category?.description || "")}" placeholder="Short category summary">
      </label>
      <label class="checkbox-row">
        <input type="checkbox" name="is_active" ${category ? (category.is_active ? "checked" : "") : "checked"}>
        <span>Active on storefront</span>
      </label>
      <button class="btn btn-primary full" type="submit">${isEdit ? "Save Category" : "Create Category"}</button>
    </form>`);

  $("#modalCloseX").addEventListener("click", closeModal);
  $("#categoryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const payload = {
      name: fd.get("name"),
      icon: fd.get("icon"),
      slug: fd.get("slug"),
      sort_order: Number(fd.get("sort_order") || 0),
      description: fd.get("description"),
      is_active: fd.get("is_active") === "on"
    };
    try {
      if (isEdit) {
        await api(`/admin/categories/${category.id}`, { method: "PUT", body: JSON.stringify(payload) });
        toast("Category updated.");
      } else {
        await api("/admin/categories", { method: "POST", body: JSON.stringify(payload) });
        toast("Category created.");
      }
      closeModal();
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
  });
}

function openDispatchModal(order) {
  const statuses = ["Placed", "Confirmed", "Packed", "Out for Delivery", "Delivered", "Cancelled"];
  openModal(`
    <div class="modal-head">
      <div>
        <div class="eyebrow">ORDER DISPATCH</div>
        <h2>Order #${order.id} · ${escapeHtml(order.tracking_code || "")}</h2>
        <p class="muted">${escapeHtml(order.customer_name)} · ${escapeHtml(order.address)}, ${escapeHtml(order.city)}</p>
      </div>
      <button class="close-btn" type="button" id="modalCloseX">×</button>
    </div>
    <form class="modal-form" id="dispatchForm">
      <label>Order Status
        <select name="status" id="dispatchStatusSelect">
          ${statuses.map((s) => `<option value="${s}" ${order.status === s ? "selected" : ""}>${s}</option>`).join("")}
        </select>
      </label>
      <div class="form-grid-2">
        <label>Delivery Partner Name
          <input name="courier_name" value="${escapeHtml(order.courier_name || "")}" placeholder="Rider name">
        </label>
        <label>Partner Phone
          <input name="courier_phone" value="${escapeHtml(order.courier_phone || "")}" placeholder="Contact number">
        </label>
      </div>
      <div class="form-grid-2">
        <label>Estimated Delivery (ETA)
          <input name="estimated_delivery" value="${escapeHtml(order.estimated_delivery || state.storeConfig.default_eta || "30–45 mins")}">
        </label>
        <label>Location Checkpoint
          <input name="location" placeholder="Dispatch hub">
        </label>
      </div>
      <label>Customer Tracking Note
        <input name="note" placeholder="Optional update note">
      </label>
      <label>Delivery Instructions
        <textarea name="delivery_notes" placeholder="Instructions">${escapeHtml(order.delivery_notes || "")}</textarea>
      </label>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-outline" type="button" id="quickOutForDeliveryBtn" style="flex:1;">🚚 Out for Delivery</button>
        <button class="btn btn-primary" type="submit" style="flex:1;">Save Update</button>
      </div>
    </form>`);

  $("#modalCloseX").addEventListener("click", closeModal);
  $("#quickOutForDeliveryBtn").addEventListener("click", () => {
    $("#dispatchStatusSelect").value = "Out for Delivery";
    $("#dispatchForm").requestSubmit();
  });

  $("#dispatchForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.currentTarget).entries());
    try {
      const res = await api(`/admin/orders/${order.id}/status`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      toast(res.message);
      closeModal();
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
  });
}

document.addEventListener("click", async (e) => {
  const tabBtn = e.target.closest("[data-admin-tab]");
  if (tabBtn) {
    adminState.tab = tabBtn.dataset.adminTab;
    renderAdminTab();
    return;
  }

  const goTab = e.target.closest("[data-go-tab]");
  if (goTab) {
    adminState.tab = goTab.dataset.goTab;
    renderAdminTab();
    return;
  }

  const orderStatusBtn = e.target.closest("[data-order-status]");
  if (orderStatusBtn) {
    adminState.orderFilterStatus = orderStatusBtn.dataset.orderStatus;
    renderAdminTab();
    return;
  }

  const stockFilterBtn = e.target.closest("[data-stock-filter]");
  if (stockFilterBtn) {
    adminState.stockFilter = stockFilterBtn.dataset.stockFilter;
    renderAdminStock($("#adminTabContent"));
    return;
  }

  const quickAdvance = e.target.closest("[data-quick-advance]");
  if (quickAdvance) {
    const id = quickAdvance.dataset.quickAdvance;
    const nextStatus = quickAdvance.dataset.nextStatus;
    if (nextStatus === "Out for Delivery") {
      const order = adminState.orders.find((o) => String(o.id) === String(id));
      if (order) {
        openDispatchModal({ ...order, status: "Out for Delivery" });
        return;
      }
    }
    quickAdvance.disabled = true;
    try {
      const res = await api(`/admin/orders/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus })
      });
      toast(res.message);
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
      quickAdvance.disabled = false;
    }
    return;
  }

  const openDispatch = e.target.closest("[data-open-dispatch]");
  if (openDispatch) {
    const order = adminState.orders.find((o) => String(o.id) === String(openDispatch.dataset.openDispatch));
    if (order) openDispatchModal(order);
    return;
  }

  if (e.target.closest("#addProductBtn")) {
    openProductModal(null);
    return;
  }

  const editProd = e.target.closest("[data-edit-product]");
  if (editProd) {
    const prod = adminState.products.find((p) => String(p.id) === String(editProd.dataset.editProduct));
    if (prod) openProductModal(prod);
    return;
  }

  const stockDelta = e.target.closest("[data-stock-delta]");
  if (stockDelta) {
    const id = stockDelta.dataset.stockDelta;
    const delta = Number(stockDelta.dataset.delta);
    try {
      await api(`/admin/products/${id}/stock`, {
        method: "PATCH",
        body: JSON.stringify({ delta })
      });
      toast("Stock updated.");
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const toggleProd = e.target.closest("[data-toggle-product]");
  if (toggleProd) {
    const id = toggleProd.dataset.toggleProduct;
    const active = toggleProd.dataset.active === "true";
    try {
      await api(`/admin/products/${id}/stock`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: active })
      });
      toast(active ? "Product activated." : "Product hidden.");
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const delProd = e.target.closest("[data-delete-product]");
  if (delProd) {
    const id = delProd.dataset.deleteProduct;
    if (!confirm("Delete this product permanently?")) return;
    try {
      const res = await api(`/admin/products/${id}`, { method: "DELETE" });
      toast(res.message);
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  if (e.target.closest("#addCategoryBtn")) {
    openCategoryModal(null);
    return;
  }

  const editCat = e.target.closest("[data-edit-category]");
  if (editCat) {
    const cat = adminState.categories.find((c) => String(c.id) === String(editCat.dataset.editCategory));
    if (cat) openCategoryModal(cat);
    return;
  }

  const delCat = e.target.closest("[data-delete-category]");
  if (delCat) {
    const id = delCat.dataset.deleteCategory;
    const cat = adminState.categories.find((c) => String(c.id) === String(id));
    if (!cat) return;
    const force = cat.product_count > 0;
    const msg = force
      ? `Category "${cat.name}" has ${cat.product_count} product(s). Delete it and mark those products Uncategorized?`
      : `Delete category "${cat.name}"?`;
    if (!confirm(msg)) return;
    try {
      const res = await api(`/admin/categories/${id}${force ? "?force=true" : ""}`, { method: "DELETE" });
      toast(res.message);
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const toggleRole = e.target.closest("[data-toggle-role]");
  if (toggleRole) {
    const id = toggleRole.dataset.toggleRole;
    const nextRole = toggleRole.dataset.nextRole;
    if (!confirm(`Change this user's role to ${nextRole}?`)) return;
    try {
      await api(`/admin/users/${id}/role`, { method: "PATCH", body: JSON.stringify({ role: nextRole }) });
      toast(`User role updated to ${nextRole}.`);
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
  }
});

document.addEventListener("input", (e) => {
  if (e.target.id === "adminOrderSearch") {
    const pos = e.target.selectionStart ?? e.target.value.length;
    adminState.orderSearch = e.target.value;
    renderAdminOrders($("#adminTabContent"));
    const el = $("#adminOrderSearch");
    el.focus();
    el.setSelectionRange(pos, pos);
  }
  if (e.target.id === "adminProductSearch") {
    const pos = e.target.selectionStart ?? e.target.value.length;
    adminState.productSearch = e.target.value;
    renderAdminProducts($("#adminTabContent"));
    const el = $("#adminProductSearch");
    el.focus();
    el.setSelectionRange(pos, pos);
  }
  if (e.target.id === "adminStockSearch") {
    const pos = e.target.selectionStart ?? e.target.value.length;
    adminState.stockSearch = e.target.value;
    renderAdminStock($("#adminTabContent"));
    const el = $("#adminStockSearch");
    el.focus();
    el.setSelectionRange(pos, pos);
  }
});

document.addEventListener("change", (e) => {
  if (e.target.id === "adminProductCategory") {
    adminState.productCategory = e.target.value;
    renderAdminProducts($("#adminTabContent"));
  }
});

document.addEventListener("submit", async (e) => {
  if (e.target.id === "storeSettingsForm") {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      store_open: fd.get("store_open") === "on",
      announcement_text: fd.get("announcement_text"),
      delivery_fee: Number(fd.get("delivery_fee")),
      free_delivery_threshold: Number(fd.get("free_delivery_threshold")),
      default_eta: fd.get("default_eta")
    };
    try {
      const updated = await api("/admin/settings", { method: "PUT", body: JSON.stringify(payload) });
      adminState.settings = updated;
      state.storeConfig = updated;
      toast("Store settings saved.");
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  const stockForm = e.target.closest("[data-set-stock-form]");
  if (stockForm) {
    e.preventDefault();
    const id = stockForm.dataset.setStockForm;
    const stock = Number(new FormData(stockForm).get("stock"));
    try {
      await api(`/admin/products/${id}/stock`, {
        method: "PATCH",
        body: JSON.stringify({ stock })
      });
      toast("Stock level saved.");
      await loadAdminConsole();
    } catch (err) {
      toast(err.message);
    }
  }
});

$("#adminRefreshBtn").addEventListener("click", loadAdminConsole);
$("#adminLogoutBtn").addEventListener("click", () => {
  clearSession();
  window.location.replace("index.html");
});
$("#modalBackdrop").addEventListener("click", (e) => {
  if (e.target === $("#modalBackdrop")) closeModal();
});

(async function initAdminDashboard() {
  const user = await requireSession("admin");
  if (!user) return;
  $("#adminOperatorName").textContent = user.name;
  await loadAdminConsole();
})();
