const API = ["localhost", "127.0.0.1"].includes(window.location.hostname)
  ? "http://localhost:5000/api"
  : "https://cloud-computing-4s62.onrender.com/api";
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const TOKEN_KEY = "ogs_token";
const USER_KEY = "ogs_user";
const CART_KEY = "ogs_cart";

const state = {
  storeConfig: {
    announcement_text: "Free delivery on orders above ₹500",
    delivery_fee: 40,
    free_delivery_threshold: 500,
    store_open: true,
    default_eta: "30–45 mins"
  },
  categories: [],
  products: [],
  cart: JSON.parse(localStorage.getItem(CART_KEY) || "[]"),
  token: localStorage.getItem(TOKEN_KEY) || "",
  currentUser: JSON.parse(localStorage.getItem(USER_KEY) || "null"),
  activeCategory: "",
  activeSection: "home"
};

const ORDER_STEPS = ["Placed", "Confirmed", "Packed", "Out for Delivery", "Delivered"];

function money(value) {
  return `₹${Number(value || 0).toFixed(2)}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function toast(message) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(`${API}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (
      response.status === 401 &&
      state.token &&
      !path.startsWith("/auth/login") &&
      !path.startsWith("/auth/password")
    ) {
      clearSession();
    }
    throw new Error(data.message || "Something went wrong.");
  }
  return data;
}

function setSession(user, token) {
  state.currentUser = user;
  state.token = token;
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  localStorage.setItem(TOKEN_KEY, token);
}

function clearSession() {
  state.currentUser = null;
  state.token = "";
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(TOKEN_KEY);
}

function redirectByRole(user) {
  if (!user) return;
  window.location.replace(user.role === "admin" ? "admin.html" : "user.html");
}

async function requireSession(expectedRole) {
  if (!state.token) {
    window.location.replace("index.html");
    return null;
  }
  try {
    const user = await api("/auth/me");
    setSession(user, state.token);
    if (expectedRole === "admin" && user.role !== "admin") {
      window.location.replace("user.html");
      return null;
    }
    if (expectedRole === "user" && user.role === "admin") {
      window.location.replace("admin.html");
      return null;
    }
    return user;
  } catch {
    clearSession();
    window.location.replace("index.html");
    return null;
  }
}

function statusClass(status) {
  return "status-" + String(status || "placed").toLowerCase().replace(/\s+/g, "-");
}

function statusPill(status) {
  const icons = {
    Placed: "📝",
    Confirmed: "✓",
    Packed: "📦",
    "Out for Delivery": "🚚",
    Delivered: "✅",
    Cancelled: "✕"
  };
  return `<span class="status-pill ${statusClass(status)}">${icons[status] || "•"} ${escapeHtml(status)}</span>`;
}

function openModal(html) {
  const content = $("#modalContent");
  const backdrop = $("#modalBackdrop");
  if (!content || !backdrop) return;
  content.innerHTML = html;
  backdrop.classList.add("show");
}

function closeModal() {
  const backdrop = $("#modalBackdrop");
  if (backdrop) backdrop.classList.remove("show");
}
