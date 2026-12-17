const trackingState = {
  orders: [],
  selectedOrderId: null,
  timer: null
};

async function refreshActiveDeliveryBadge() {
  const badge = $("#activeDeliveryBadge");
  if (!state.token || !state.currentUser) {
    badge.classList.add("hidden");
    return;
  }
  try {
    const orders = await api("/orders");
    trackingState.orders = orders;
    const activeCount = orders.filter((o) => !["Delivered", "Cancelled"].includes(o.status)).length;
    if (activeCount > 0) {
      badge.textContent = activeCount;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  } catch {
    badge.classList.add("hidden");
  }
}

function stopTrackingAutoRefresh() {
  if (trackingState.timer) {
    clearInterval(trackingState.timer);
    trackingState.timer = null;
  }
}

async function loadTrackingView(preferredOrderId = null) {
  if (preferredOrderId) trackingState.selectedOrderId = Number(preferredOrderId);
  const container = $("#trackingContent");

  if (!state.currentUser || !state.token) {
    window.location.replace("index.html");
    return;
  }

  try {
    const orders = await api("/orders");
    trackingState.orders = orders;
    const activeCount = orders.filter((o) => !["Delivered", "Cancelled"].includes(o.status)).length;
    const badge = $("#activeDeliveryBadge");
    if (activeCount > 0) {
      badge.textContent = activeCount;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }

    if (!orders.length) {
      container.innerHTML = `
        <div class="admin-panel" style="text-align:center;padding:42px;">
          <h3>No orders placed yet</h3>
          <p class="muted">Once you place an order, you can track its delivery status here.</p>
          <button class="btn btn-primary" id="trackingShopNowBtn" type="button" style="margin-top:12px;">Shop Products →</button>
        </div>`;
      $("#trackingShopNowBtn").addEventListener("click", () => window.showUserSection("shop"));
      return;
    }

    const exists = orders.some((o) => Number(o.id) === Number(trackingState.selectedOrderId));
    if (!exists) {
      const activeFirst = orders.find((o) => !["Delivered", "Cancelled"].includes(o.status));
      trackingState.selectedOrderId = Number((activeFirst || orders[0]).id);
    }

    renderTrackingWorkspace();

    stopTrackingAutoRefresh();
    trackingState.timer = setInterval(() => {
      if (state.activeSection === "orders" && state.token) {
        loadTrackingView(trackingState.selectedOrderId);
      } else {
        stopTrackingAutoRefresh();
      }
    }, 15000);
  } catch (e) {
    container.innerHTML = `<div class="admin-panel"><p class="muted">${escapeHtml(e.message)}</p></div>`;
  }
}

function renderDeliveryStepper(order) {
  if (order.status === "Cancelled") {
    return `
      <div class="cancelled-banner">
        ✕ This order was cancelled. Any reserved inventory has been restored.
      </div>`;
  }

  const currentIndex = Math.max(0, ORDER_STEPS.indexOf(order.status));
  const stepIcons = ["1", "2", "3", "🚚", "✓"];

  return `
    <div class="delivery-stepper">
      ${ORDER_STEPS.map((step, idx) => {
        const isCompleted = idx < currentIndex || order.status === "Delivered";
        const isCurrent = idx === currentIndex && order.status !== "Delivered";
        const isTransit = isCurrent && step === "Out for Delivery";
        return `
          <div class="step-node ${isCompleted ? "completed" : ""} ${isCurrent ? "current" : ""} ${isTransit ? "is-transit" : ""}">
            <div class="step-circle">${isCompleted ? "✓" : stepIcons[idx]}</div>
            <div class="step-label">${escapeHtml(step)}</div>
          </div>`;
      }).join("")}
    </div>`;
}

function renderTrackingWorkspace() {
  const container = $("#trackingContent");
  const selected = trackingState.orders.find((o) => Number(o.id) === Number(trackingState.selectedOrderId)) || trackingState.orders[0];

  const listHtml = trackingState.orders.map((o) => `
    <button type="button" class="track-order-item ${Number(o.id) === Number(selected.id) ? "active" : ""}" data-select-order="${o.id}">
      <div class="track-order-top">
        <strong>Order #${o.id}</strong>
        ${statusPill(o.status)}
      </div>
      <div class="track-code-tag">${escapeHtml(o.tracking_code || `OGS-${o.id}`)}</div>
      <div class="track-order-meta">
        <span>${o.items.length} item${o.items.length === 1 ? "" : "s"} · ${money(o.total)}</span>
        <span>${new Date(o.created_at).toLocaleDateString()}</span>
      </div>
    </button>
  `).join("");

  const isTransit = selected.status === "Out for Delivery";
  const events = [...(selected.tracking_events || [])].reverse();

  const detailHtml = `
    <div class="tracking-detail-card">
      <div class="tracking-detail-head">
        <div>
          <div class="eyebrow">ORDER #${selected.id} · ${escapeHtml(selected.payment_method)}</div>
          <h3 style="margin:6px 0 4px;font-size:22px;">${escapeHtml(selected.status === "Out for Delivery" ? "Your groceries are on the way!" : selected.status === "Delivered" ? "Delivered to your doorstep" : `Order is ${selected.status}`)}</h3>
          <div class="tracking-code-pill">
            <span>Tracking: ${escapeHtml(selected.tracking_code || `OGS-${selected.id}`)}</span>
            <button type="button" class="copy-mini-btn" data-copy-code="${escapeHtml(selected.tracking_code || "")}">Copy</button>
          </div>
        </div>
        <div style="text-align:right;">
          ${statusPill(selected.status)}
          <div class="muted" style="font-size:11.5px;margin-top:8px;">Placed ${new Date(selected.created_at).toLocaleString()}</div>
          ${selected.delivered_at ? `<div class="muted" style="font-size:11.5px;">Delivered ${new Date(selected.delivered_at).toLocaleString()}</div>` : ""}
        </div>
      </div>

      ${renderDeliveryStepper(selected)}

      <div class="tracking-info-grid">
        <div class="info-panel ${isTransit ? "highlight-transit" : ""}">
          <h4>${isTransit ? "🚚 Live Courier Dispatch" : "Delivery Partner & ETA"}</h4>
          <p><strong>Estimated Arrival:</strong> ${escapeHtml(selected.estimated_delivery || "30–45 mins")}</p>
          <p><strong>Rider / Partner:</strong> ${selected.courier_name ? escapeHtml(selected.courier_name) : '<span class="muted">Assigning partner at dispatch</span>'}</p>
          <p><strong>Partner Phone:</strong> ${selected.courier_phone ? `<a href="tel:${escapeHtml(selected.courier_phone)}" style="color:var(--green);font-weight:700;">${escapeHtml(selected.courier_phone)}</a>` : '<span class="muted">Will appear once out for delivery</span>'}</p>
          ${selected.delivery_notes ? `<p><strong>Note:</strong> ${escapeHtml(selected.delivery_notes)}</p>` : ""}
        </div>

        <div class="info-panel">
          <h4>📍 Delivery Destination</h4>
          <p><strong>${escapeHtml(selected.customer_name)}</strong> · ${escapeHtml(selected.phone)}</p>
          <p>${escapeHtml(selected.address)}</p>
          <p>${escapeHtml(selected.city)} – ${escapeHtml(selected.postal_code)}</p>
          <p><strong>Payment:</strong> ${money(selected.total)} (${escapeHtml(selected.payment_method)})</p>
        </div>
      </div>

      <div class="timeline-section">
        <h4>Live Activity Timeline</h4>
        <div class="timeline-list">
          ${events.length ? events.map((ev) => `
            <div class="timeline-event">
              <div class="timeline-event-top">
                <strong>${escapeHtml(ev.title)}</strong>
                <span>${new Date(ev.created_at).toLocaleString()}</span>
              </div>
              <p>${escapeHtml(ev.description || "")}</p>
              <small>${ev.location ? `📍 ${escapeHtml(ev.location)}` : ""}${ev.updated_by ? ` · Updated by ${escapeHtml(ev.updated_by)}` : ""}</small>
            </div>
          `).join("") : '<p class="muted">Waiting for first tracking event.</p>'}
        </div>
      </div>

      <div class="items-breakdown">
        ${selected.items.map((item) => `
          <div class="items-breakdown-row">
            <span>${escapeHtml(item.product_name)} × ${item.quantity}</span>
            <strong>${money(item.line_total)}</strong>
          </div>
        `).join("")}
        <div class="items-breakdown-row">
          <span>Delivery Fee</span>
          <strong>${Number(selected.delivery_fee) === 0 ? "FREE" : money(selected.delivery_fee)}</strong>
        </div>
        <div class="items-breakdown-row items-breakdown-total">
          <span>Order Total</span>
          <strong>${money(selected.total)}</strong>
        </div>
      </div>

      ${selected.status === "Placed" ? `
        <div style="margin-top:16px;display:flex;justify-content:flex-end;">
          <button type="button" class="btn btn-danger btn-sm" id="cancelMyOrderBtn" data-cancel-order="${selected.id}">Cancel Order</button>
        </div>` : ""}
    </div>`;

  container.innerHTML = `
    <div class="tracking-layout">
      <aside class="tracking-orders-list">${listHtml}</aside>
      <div>${detailHtml}</div>
    </div>`;
}

document.addEventListener("click", async (e) => {
  const selectBtn = e.target.closest("[data-select-order]");
  if (selectBtn) {
    trackingState.selectedOrderId = Number(selectBtn.dataset.selectOrder);
    renderTrackingWorkspace();
    return;
  }

  const copyBtn = e.target.closest("[data-copy-code]");
  if (copyBtn && copyBtn.dataset.copyCode) {
    try {
      await navigator.clipboard.writeText(copyBtn.dataset.copyCode);
      toast(`Copied ${copyBtn.dataset.copyCode}`);
    } catch {
      toast(copyBtn.dataset.copyCode);
    }
    return;
  }

  const cancelBtn = e.target.closest("[data-cancel-order]");
  if (cancelBtn) {
    const id = cancelBtn.dataset.cancelOrder;
    if (!confirm(`Cancel Order #${id}? Stock will be restored.`)) return;
    cancelBtn.disabled = true;
    try {
      await api(`/orders/${id}/cancel`, { method: "POST" });
      toast(`Order #${id} cancelled.`);
      await loadTrackingView(id);
      if (typeof window.loadCatalog === "function") await window.loadCatalog();
    } catch (err) {
      toast(err.message);
      cancelBtn.disabled = false;
    }
  }
});

$("#trackingLookupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("#trackingLookupInput").value.trim();
  if (!code) return toast("Enter a tracking code or order number.");
  if (!state.token) {
    window.location.replace("index.html");
    return;
  }
  try {
    const order = await api(`/track/${encodeURIComponent(code)}`);
    const exists = trackingState.orders.some((o) => Number(o.id) === Number(order.id));
    if (!exists) trackingState.orders.unshift(order);
    trackingState.selectedOrderId = Number(order.id);
    renderTrackingWorkspace();
    toast(`Showing live status for ${order.tracking_code || `#${order.id}`}`);
  } catch (err) {
    toast(err.message);
  }
});

$("#trackingRefreshBtn").addEventListener("click", () => loadTrackingView(trackingState.selectedOrderId));
$("#trackingBackBtn").addEventListener("click", () => window.showUserSection("shop"));

window.loadTrackingView = loadTrackingView;
window.stopTrackingAutoRefresh = stopTrackingAutoRefresh;
window.refreshActiveDeliveryBadge = refreshActiveDeliveryBadge;
