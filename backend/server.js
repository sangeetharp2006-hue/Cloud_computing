const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");
const db = require("./db");
const initDb = require("./initDb");
const { auth, requireAdmin } = require("./middleware/auth");

const app = express();
app.set("trust proxy", 1);

const defaultOrigins = [
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  "http://localhost:5000",
  "http://127.0.0.1:5000",
  "https://cloud-computing-4s62.onrender.com",
  "https://cloud-computing-cyan-seven.vercel.app",
  "https://cloud-computing-hx8de5oef-sangeetharp2006-5061s-projects.vercel.app"
];

if (process.env.RENDER_EXTERNAL_URL) {
  defaultOrigins.push(process.env.RENDER_EXTERNAL_URL);
}

const envOrigins = (process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = new Set([...defaultOrigins, ...envOrigins]);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const normalized = origin.replace(/\/+$/, "");
  if (allowedOrigins.has(normalized)) return true;
  return /^https:\/\/cloud-computing(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(normalized);
}

const corsOptions = {
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) return callback(null, true);
    return callback(null, false);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "2mb" }));
app.use("/api/auth/login", rateLimit({ windowMs: 15 * 60 * 1000, max: 40 }));
app.use("/api/auth/forgot-password", rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }));
app.use("/api/auth/reset-password", rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }));
app.use("/api/auth/register", rateLimit({ windowMs: 15 * 60 * 1000, max: 30 }));

const ORDER_STATUSES = ["Placed", "Confirmed", "Packed", "Out for Delivery", "Delivered", "Cancelled"];

const STATUS_TRACKING_META = {
  Placed: {
    title: "Order Placed",
    description: "We received your order and sent it to the store team.",
    location: "Online Grocery Shop"
  },
  Confirmed: {
    title: "Order Confirmed",
    description: "Store team verified item availability and started preparation.",
    location: "Store Fresh Hub"
  },
  Packed: {
    title: "Packed & Quality Checked",
    description: "Your fresh groceries are packed and ready for rider pickup.",
    location: "Store Packing Bay"
  },
  "Out for Delivery": {
    title: "Out for Delivery",
    description: "Your delivery partner is on the way to your doorstep.",
    location: "En route to customer"
  },
  Delivered: {
    title: "Order Delivered",
    description: "Order delivered successfully. Thank you for shopping with Online Grocery Shop.",
    location: "Customer Doorstep"
  },
  Cancelled: {
    title: "Order Cancelled",
    description: "This order was cancelled and inventory has been restored.",
    location: "Online Grocery Shop"
  }
};

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseId(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

async function getStoreConfig() {
  const result = await db.query("SELECT key, value FROM store_settings");
  const map = Object.fromEntries(result.rows.map((r) => [r.key, r.value]));
  return {
    announcement_text: map.announcement_text || "Free delivery on orders above ₹500",
    delivery_fee: Number(map.delivery_fee ?? 40),
    free_delivery_threshold: Number(map.free_delivery_threshold ?? 500),
    store_open: map.store_open !== "false",
    default_eta: map.default_eta || "30–45 mins"
  };
}

async function attachOrderDetails(orders) {
  if (!orders.length) return orders;
  const orderIds = orders.map((o) => Number(o.id));
  const [itemsRes, eventsRes] = await Promise.all([
    db.query(
      "SELECT id, order_id, product_id, product_name, quantity, unit_price, line_total FROM order_items WHERE order_id = ANY($1::bigint[]) ORDER BY id",
      [orderIds]
    ),
    db.query(
      "SELECT id, order_id, status, title, description, location, updated_by, created_at FROM order_tracking_events WHERE order_id = ANY($1::bigint[]) ORDER BY created_at ASC, id ASC",
      [orderIds]
    )
  ]);

  const itemsByOrder = new Map();
  for (const item of itemsRes.rows) {
    const key = String(item.order_id);
    if (!itemsByOrder.has(key)) itemsByOrder.set(key, []);
    itemsByOrder.get(key).push(item);
  }

  const eventsByOrder = new Map();
  for (const evt of eventsRes.rows) {
    const key = String(evt.order_id);
    if (!eventsByOrder.has(key)) eventsByOrder.set(key, []);
    eventsByOrder.get(key).push(evt);
  }

  return orders.map((o) => ({
    ...o,
    items: itemsByOrder.get(String(o.id)) || [],
    tracking_events: eventsByOrder.get(String(o.id)) || []
  }));
}

app.param("id", (req, res, next, val) => {
  const id = parseId(val);
  if (!id) return res.status(400).json({ message: "Invalid ID parameter." });
  req.params.id = id;
  next();
});

// ---------- Health & Store Config ----------
app.get("/api/health", async (_req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(500).json({ status: "error", database: "unavailable" });
  }
});

app.get("/api/store-config", async (_req, res) => {
  try {
    res.json(await getStoreConfig());
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load store configuration." });
  }
});

// ---------- Public Catalog ----------
app.get("/api/categories", async (_req, res) => {
  try {
    const result = await db.query(
      `SELECT c.id, c.name, c.slug, c.icon, c.description, c.sort_order,
              COUNT(p.id) FILTER (WHERE p.is_active = TRUE)::int AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id
       WHERE c.is_active = TRUE
       GROUP BY c.id
       ORDER BY c.sort_order ASC, c.name ASC`
    );
    res.json(result.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load categories." });
  }
});

app.get("/api/products", async (req, res) => {
  try {
    const values = [];
    let sql = `SELECT p.id, p.category_id, p.name, p.description, p.price, p.unit, p.image_url,
                      p.stock, c.name AS category, c.slug AS category_slug, c.icon AS category_icon
               FROM products p
               LEFT JOIN categories c ON c.id = p.category_id
               WHERE p.is_active = TRUE AND (c.id IS NULL OR c.is_active = TRUE)`;
    if (req.query.category) {
      values.push(req.query.category);
      sql += ` AND c.slug = $${values.length}`;
    }
    if (req.query.search) {
      values.push(`%${req.query.search}%`);
      sql += ` AND (p.name ILIKE $${values.length} OR p.description ILIKE $${values.length} OR COALESCE(c.name,'') ILIKE $${values.length})`;
    }
    const sortMap = {
      price_asc: "p.price ASC, p.id ASC",
      price_desc: "p.price DESC, p.id ASC",
      name_asc: "p.name ASC",
      newest: "p.created_at DESC, p.id DESC"
    };
    sql += ` ORDER BY ${sortMap[req.query.sort] || "p.id ASC"}`;
    const result = await db.query(sql, values);
    res.json(result.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load products." });
  }
});

// ---------- Authentication ----------
app.post("/api/auth/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 8) {
    return res.status(400).json({ message: "Enter your name, valid email and password (at least 8 characters)." });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = await db.query(
      "INSERT INTO users(name, email, password_hash, role) VALUES($1, $2, $3, 'user') RETURNING id, name, email, role",
      [name.trim(), email.trim().toLowerCase(), hash]
    );
    const user = result.rows[0];
    const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: "7d" });
    res.status(201).json({ user, token });
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ message: "An account with this email already exists." });
    console.error(e);
    res.status(500).json({ message: "Registration failed." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await db.query("SELECT * FROM users WHERE email=$1", [(email || "").trim().toLowerCase()]);
    const userRow = result.rows[0];
    if (!userRow || !(await bcrypt.compare(password || "", userRow.password_hash))) {
      return res.status(401).json({ message: "Incorrect email or password." });
    }
    const user = { id: userRow.id, name: userRow.name, email: userRow.email, role: userRow.role || "user" };
    const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: "7d" });
    res.json({ user, token });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Login failed." });
  }
});

app.post("/api/auth/forgot-password", async (req, res) => {
  const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
  if (!cleanEmail) return res.status(400).json({ message: "Enter your registered email address." });
  try {
    const userRes = await db.query("SELECT id, email FROM users WHERE email=$1", [cleanEmail]);
    if (!userRes.rows[0]) {
      return res.status(404).json({ message: "No account found with this email address." });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await bcrypt.hash(code, 10);
    await db.query("UPDATE password_resets SET used = TRUE WHERE email = $1 AND used = FALSE", [cleanEmail]);
    await db.query(
      "INSERT INTO password_resets(email, code_hash, expires_at) VALUES($1, $2, NOW() + INTERVAL '15 minutes')",
      [cleanEmail, codeHash]
    );
    console.log(`Password reset code for ${cleanEmail}: ${code}`);
    const payload = { message: "A 6-digit verification code has been generated (valid for 15 minutes)." };
    if (process.env.NODE_ENV !== "production") {
      payload.reset_code = code;
    }
    res.json(payload);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not start password reset." });
  }
});

app.post("/api/auth/reset-password", async (req, res) => {
  const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
  const code = String(req.body?.code || "").trim();
  const newPassword = String(req.body?.newPassword || "");
  if (!cleanEmail || !code || newPassword.length < 8) {
    return res.status(400).json({ message: "Enter your email, 6-digit code, and a new password (at least 8 characters)." });
  }
  try {
    const resetRes = await db.query(
      `SELECT id, code_hash
       FROM password_resets
       WHERE email = $1 AND used = FALSE AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1`,
      [cleanEmail]
    );
    const resetRow = resetRes.rows[0];
    if (!resetRow || !(await bcrypt.compare(code, resetRow.code_hash))) {
      return res.status(400).json({ message: "Invalid or expired verification code." });
    }
    const newHash = await bcrypt.hash(newPassword, 12);
    await db.query("UPDATE users SET password_hash = $1 WHERE email = $2", [newHash, cleanEmail]);
    await db.query("UPDATE password_resets SET used = TRUE WHERE id = $1", [resetRow.id]);
    res.json({ message: "Password updated successfully. Please log in." });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not reset password." });
  }
});

app.get("/api/auth/me", auth, async (req, res) => {
  res.json(req.user);
});

app.put("/api/auth/me", auth, async (req, res) => {
  const cleanName = String(req.body?.name || "").trim();
  if (!cleanName || cleanName.length > 100) {
    return res.status(400).json({ message: "Enter a valid name (up to 100 characters)." });
  }
  try {
    const result = await db.query(
      "UPDATE users SET name = $1 WHERE id = $2 RETURNING id, name, email, role",
      [cleanName, req.user.id]
    );
    res.json({ user: result.rows[0], message: "Profile updated." });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not update profile." });
  }
});

app.put("/api/auth/password", auth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ message: "Provide your current password and a new password (min 8 characters)." });
  }
  try {
    const userRes = await db.query("SELECT password_hash FROM users WHERE id = $1", [req.user.id]);
    if (!userRes.rows[0] || !(await bcrypt.compare(String(currentPassword), userRes.rows[0].password_hash))) {
      return res.status(401).json({ message: "Current password is incorrect." });
    }
    const newHash = await bcrypt.hash(String(newPassword), 12);
    await db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, req.user.id]);
    res.json({ message: "Password updated successfully." });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not update password." });
  }
});

// ---------- Customer Orders & Delivery Tracking ----------
app.post("/api/orders", auth, async (req, res) => {
  const { items, customerName, phone, address, city, postalCode, deliveryNotes } = req.body;
  if (!Array.isArray(items) || !items.length || !customerName || !phone || !address || !city || !postalCode) {
    return res.status(400).json({ message: "Complete all delivery details and add products to your cart." });
  }

  const config = await getStoreConfig();
  if (!config.store_open) {
    return res.status(400).json({ message: "Store is currently paused for new orders. Please try again shortly." });
  }

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const ids = items.map((x) => Number(x.id));
    if (ids.some((id) => !Number.isInteger(id) || id <= 0)) throw new Error("Invalid product in cart.");
    const uniqueIds = [...new Set(ids)];
    const productResult = await client.query(
      "SELECT id, name, price, stock FROM products WHERE id = ANY($1::bigint[]) AND is_active = TRUE FOR UPDATE",
      [uniqueIds]
    );
    const products = new Map(productResult.rows.map((p) => [String(p.id), p]));
    let subtotal = 0;
    const normalized = [];
    for (const item of items) {
      const product = products.get(String(Number(item.id)));
      const quantity = Number(item.quantity);
      if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        throw new Error("A cart item is invalid.");
      }
      if (product.stock < quantity) throw new Error(`${product.name} does not have enough stock.`);
      const unitPrice = Number(product.price);
      subtotal += unitPrice * quantity;
      normalized.push({ product, quantity, unitPrice });
    }

    const deliveryFee = subtotal >= config.free_delivery_threshold ? 0 : config.delivery_fee;
    const total = subtotal + deliveryFee;

    const orderRes = await client.query(
      `INSERT INTO orders(user_id, customer_name, phone, address, city, postal_code, subtotal, delivery_fee, total, payment_method, status, estimated_delivery, delivery_notes)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, 'COD', 'Placed', $10, $11)
       RETURNING *`,
      [
        req.user.id,
        customerName.trim(),
        phone.trim(),
        address.trim(),
        city.trim(),
        postalCode.trim(),
        subtotal,
        deliveryFee,
        total,
        config.default_eta,
        (deliveryNotes || "").trim()
      ]
    );

    const createdOrder = orderRes.rows[0];
    const trackingCode = `OGS-${new Date().getFullYear()}-${String(createdOrder.id).padStart(5, "0")}`;
    await client.query("UPDATE orders SET tracking_code=$1 WHERE id=$2", [trackingCode, createdOrder.id]);
    createdOrder.tracking_code = trackingCode;

    for (const item of normalized) {
      await client.query(
        `INSERT INTO order_items(order_id, product_id, product_name, quantity, unit_price, line_total)
         VALUES($1, $2, $3, $4, $5, $6)`,
        [createdOrder.id, item.product.id, item.product.name, item.quantity, item.unitPrice, item.unitPrice * item.quantity]
      );
      await client.query("UPDATE products SET stock = stock - $1, updated_at = NOW() WHERE id = $2", [
        item.quantity,
        item.product.id
      ]);
    }

    await client.query(
      `INSERT INTO order_tracking_events(order_id, status, title, description, location, updated_by)
       VALUES($1, 'Placed', $2, $3, $4, $5)`,
      [
        createdOrder.id,
        STATUS_TRACKING_META.Placed.title,
        `Order ${trackingCode} placed for Cash on Delivery (${normalized.length} item${normalized.length > 1 ? "s" : ""}).`,
        `${city.trim()} Hub`,
        req.user.name
      ]
    );

    await client.query("COMMIT");
    const [fullOrder] = await attachOrderDetails([createdOrder]);
    res.status(201).json({ message: "Order placed successfully!", order: fullOrder });
  } catch (e) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: e.message || "Could not place order." });
  } finally {
    client.release();
  }
});

app.get("/api/orders", auth, async (req, res) => {
  try {
    const orders = await db.query(
      `SELECT id, user_id, customer_name, phone, address, city, postal_code, subtotal, delivery_fee, total,
              payment_method, status, tracking_code, courier_name, courier_phone, estimated_delivery,
              delivery_notes, delivered_at, created_at, updated_at
       FROM orders
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [req.user.id]
    );
    res.json(await attachOrderDetails(orders.rows));
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load orders." });
  }
});

app.get("/api/orders/:id/tracking", auth, async (req, res) => {
  try {
    const result = await db.query("SELECT * FROM orders WHERE id = $1", [req.params.id]);
    const order = result.rows[0];
    if (!order) return res.status(404).json({ message: "Order not found." });
    if (String(order.user_id) !== String(req.user.id) && req.user.role !== "admin") {
      return res.status(403).json({ message: "Access denied for this order." });
    }
    const [detailed] = await attachOrderDetails([order]);
    res.json(detailed);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load tracking details." });
  }
});

app.get("/api/track/:code", auth, async (req, res) => {
  const code = String(req.params.code || "").trim();
  if (!code) return res.status(400).json({ message: "Enter a tracking code or order number." });
  try {
    const numericId = /^\d+$/.test(code.replace(/^#/, "")) ? Number(code.replace(/^#/, "")) : -1;
    const result = await db.query(
      `SELECT * FROM orders
       WHERE UPPER(COALESCE(tracking_code, '')) = UPPER($1) OR id = $2
       LIMIT 1`,
      [code, numericId]
    );
    const order = result.rows[0];
    if (!order) return res.status(404).json({ message: "No order matched that tracking code or order ID." });
    if (String(order.user_id) !== String(req.user.id) && req.user.role !== "admin") {
      return res.status(403).json({ message: "That order belongs to another account." });
    }
    const [detailed] = await attachOrderDetails([order]);
    res.json(detailed);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not look up tracking details." });
  }
});

app.post("/api/orders/:id/cancel", auth, async (req, res) => {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const orderRes = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [req.params.id]);
    const order = orderRes.rows[0];
    if (!order) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Order not found." });
    }
    if (String(order.user_id) !== String(req.user.id) && req.user.role !== "admin") {
      await client.query("ROLLBACK");
      return res.status(403).json({ message: "Not authorized to cancel this order." });
    }
    if (order.status !== "Placed") {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: `Order cannot be cancelled once it is ${order.status}.` });
    }

    const items = await client.query("SELECT product_id, quantity FROM order_items WHERE order_id = $1", [order.id]);
    for (const item of items.rows) {
      if (item.product_id) {
        await client.query("UPDATE products SET stock = stock + $1, updated_at = NOW() WHERE id = $2", [
          item.quantity,
          item.product_id
        ]);
      }
    }

    await client.query("UPDATE orders SET status = 'Cancelled', updated_at = NOW() WHERE id = $1", [order.id]);
    await client.query(
      `INSERT INTO order_tracking_events(order_id, status, title, description, location, updated_by)
       VALUES($1, 'Cancelled', 'Order Cancelled by Customer', $2, 'Online Grocery Shop', $3)`,
      [order.id, "Customer cancelled order prior to dispatch. Stock restored.", req.user.name]
    );

    await client.query("COMMIT");
    const updated = await db.query("SELECT * FROM orders WHERE id = $1", [order.id]);
    const [detailed] = await attachOrderDetails(updated.rows);
    res.json({ message: "Order cancelled and stock restored.", order: detailed });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error(e);
    res.status(500).json({ message: "Could not cancel order." });
  } finally {
    client.release();
  }
});

// ---------- Admin Control Center ----------
app.get("/api/admin/overview", auth, requireAdmin, async (_req, res) => {
  try {
    const [orderStats, productStats, catCount, userCount, statusBreakdown, lowStock, pendingOrders] = await Promise.all([
      db.query(`
        SELECT
          COUNT(*)::int AS total_orders,
          COALESCE(SUM(total) FILTER (WHERE status <> 'Cancelled'), 0)::numeric(10,2) AS total_revenue,
          COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE)::int AS today_orders,
          COUNT(*) FILTER (WHERE status IN ('Placed', 'Confirmed', 'Packed'))::int AS pending_dispatch,
          COUNT(*) FILTER (WHERE status = 'Out for Delivery')::int AS out_for_delivery,
          COUNT(*) FILTER (WHERE status = 'Delivered')::int AS delivered_orders
        FROM orders
      `),
      db.query(`
        SELECT
          COUNT(*)::int AS total_products,
          COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_products,
          COUNT(*) FILTER (WHERE stock > 0 AND stock <= 5 AND is_active = TRUE)::int AS low_stock_count,
          COUNT(*) FILTER (WHERE stock = 0 AND is_active = TRUE)::int AS out_of_stock_count
        FROM products
      `),
      db.query("SELECT COUNT(*)::int AS count FROM categories"),
      db.query("SELECT COUNT(*)::int AS count FROM users"),
      db.query("SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status"),
      db.query(
        `SELECT p.id, p.name, p.stock, p.unit, p.price, p.is_active, c.name AS category
         FROM products p LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.stock <= 5
         ORDER BY p.stock ASC, p.id ASC
         LIMIT 8`
      ),
      db.query(
        `SELECT * FROM orders
         WHERE status IN ('Placed', 'Confirmed', 'Packed', 'Out for Delivery')
         ORDER BY CASE status
           WHEN 'Placed' THEN 1
           WHEN 'Confirmed' THEN 2
           WHEN 'Packed' THEN 3
           WHEN 'Out for Delivery' THEN 4
           ELSE 5
         END, created_at ASC
         LIMIT 8`
      )
    ]);

    res.json({
      kpis: {
        ...orderStats.rows[0],
        ...productStats.rows[0],
        total_categories: catCount.rows[0].count,
        total_users: userCount.rows[0].count
      },
      status_breakdown: statusBreakdown.rows,
      low_stock_items: lowStock.rows,
      active_dispatch_queue: await attachOrderDetails(pendingOrders.rows),
      settings: await getStoreConfig()
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load admin overview." });
  }
});

// Admin: Products (Grocery Items)
app.get("/api/admin/products", auth, requireAdmin, async (req, res) => {
  try {
    const values = [];
    let sql = `SELECT p.id, p.category_id, p.name, p.description, p.price, p.unit, p.image_url,
                      p.stock, p.is_active, p.created_at, p.updated_at,
                      c.name AS category, c.slug AS category_slug
               FROM products p
               LEFT JOIN categories c ON c.id = p.category_id
               WHERE 1=1`;
    if (req.query.category) {
      values.push(req.query.category);
      sql += ` AND c.slug = $${values.length}`;
    }
    if (req.query.search) {
      values.push(`%${req.query.search}%`);
      sql += ` AND (p.name ILIKE $${values.length} OR p.description ILIKE $${values.length})`;
    }
    if (req.query.stockStatus === "low") sql += " AND p.stock > 0 AND p.stock <= 5";
    if (req.query.stockStatus === "out") sql += " AND p.stock = 0";
    if (req.query.stockStatus === "inactive") sql += " AND p.is_active = FALSE";
    sql += " ORDER BY p.id DESC";
    const result = await db.query(sql, values);
    res.json(result.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load products." });
  }
});

app.post("/api/admin/products", auth, requireAdmin, async (req, res) => {
  const { name, category_id, description, price, unit, image_url, stock, is_active } = req.body;
  const numPrice = Number(price);
  const numStock = Number(stock ?? 0);
  if (!name || !String(name).trim() || !Number.isFinite(numPrice) || numPrice < 0 || !Number.isInteger(numStock) || numStock < 0) {
    return res.status(400).json({ message: "Provide a valid item name, non-negative price, and integer stock." });
  }
  try {
    const result = await db.query(
      `INSERT INTO products(category_id, name, description, price, unit, image_url, stock, is_active)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        category_id ? Number(category_id) : null,
        name.trim(),
        (description || "").trim(),
        numPrice,
        (unit || "1 item").trim(),
        (image_url || "").trim(),
        numStock,
        is_active !== false
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(400).json({ message: "Could not create grocery item. Check category selection." });
  }
});

app.put("/api/admin/products/:id", auth, requireAdmin, async (req, res) => {
  const { name, category_id, description, price, unit, image_url, stock, is_active } = req.body;
  const numPrice = Number(price);
  const numStock = Number(stock ?? 0);
  if (!name || !String(name).trim() || !Number.isFinite(numPrice) || numPrice < 0 || !Number.isInteger(numStock) || numStock < 0) {
    return res.status(400).json({ message: "Provide a valid item name, non-negative price, and integer stock." });
  }
  try {
    const result = await db.query(
      `UPDATE products
       SET category_id = $1, name = $2, description = $3, price = $4, unit = $5,
           image_url = $6, stock = $7, is_active = $8, updated_at = NOW()
       WHERE id = $9
       RETURNING *`,
      [
        category_id ? Number(category_id) : null,
        name.trim(),
        (description || "").trim(),
        numPrice,
        (unit || "1 item").trim(),
        (image_url || "").trim(),
        numStock,
        is_active !== false,
        req.params.id
      ]
    );
    if (!result.rows[0]) return res.status(404).json({ message: "Product not found." });
    res.json(result.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(400).json({ message: "Could not update grocery item." });
  }
});

app.patch("/api/admin/products/:id/stock", auth, requireAdmin, async (req, res) => {
  const { stock, delta, is_active } = req.body;
  try {
    const existing = await db.query("SELECT * FROM products WHERE id = $1", [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ message: "Product not found." });

    let nextStock = existing.rows[0].stock;
    if (delta !== undefined) {
      nextStock = Math.max(0, Number(existing.rows[0].stock) + Number(delta));
    } else if (stock !== undefined) {
      nextStock = Number(stock);
    }
    if (!Number.isInteger(nextStock) || nextStock < 0) {
      return res.status(400).json({ message: "Stock must be a non-negative integer." });
    }
    const nextActive = typeof is_active === "boolean" ? is_active : existing.rows[0].is_active;

    const updated = await db.query(
      "UPDATE products SET stock = $1, is_active = $2, updated_at = NOW() WHERE id = $3 RETURNING *",
      [nextStock, nextActive, req.params.id]
    );
    res.json(updated.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not update product status." });
  }
});

app.delete("/api/admin/products/:id", auth, requireAdmin, async (req, res) => {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE order_items SET product_id = NULL WHERE product_id = $1", [req.params.id]);
    const deleted = await client.query("DELETE FROM products WHERE id = $1 RETURNING id, name", [req.params.id]);
    if (!deleted.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Product not found." });
    }
    await client.query("COMMIT");
    res.json({ message: `${deleted.rows[0].name} deleted.` });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error(e);
    res.status(500).json({ message: "Could not delete product." });
  } finally {
    client.release();
  }
});

// Admin: Categories
app.get("/api/admin/categories", auth, requireAdmin, async (_req, res) => {
  try {
    const result = await db.query(
      `SELECT c.id, c.name, c.slug, c.icon, c.description, c.sort_order, c.is_active, c.created_at,
              COUNT(p.id)::int AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY c.sort_order ASC, c.name ASC`
    );
    res.json(result.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load categories." });
  }
});

app.post("/api/admin/categories", auth, requireAdmin, async (req, res) => {
  const { name, slug, icon, description, sort_order, is_active } = req.body;
  const cleanName = String(name || "").trim();
  const cleanSlug = slugify(slug || cleanName);
  if (!cleanName || !cleanSlug) {
    return res.status(400).json({ message: "Category name is required." });
  }
  try {
    const result = await db.query(
      `INSERT INTO categories(name, slug, icon, description, sort_order, is_active)
       VALUES($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [cleanName, cleanSlug, (icon || "🛒").trim(), (description || "").trim(), Number(sort_order || 0), is_active !== false]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ message: "A category with this name or slug already exists." });
    console.error(e);
    res.status(500).json({ message: "Could not create category." });
  }
});

app.put("/api/admin/categories/:id", auth, requireAdmin, async (req, res) => {
  const { name, slug, icon, description, sort_order, is_active } = req.body;
  const cleanName = String(name || "").trim();
  const cleanSlug = slugify(slug || cleanName);
  if (!cleanName || !cleanSlug) {
    return res.status(400).json({ message: "Category name and slug are required." });
  }
  try {
    const result = await db.query(
      `UPDATE categories
       SET name = $1, slug = $2, icon = $3, description = $4, sort_order = $5, is_active = $6
       WHERE id = $7
       RETURNING *`,
      [cleanName, cleanSlug, (icon || "🛒").trim(), (description || "").trim(), Number(sort_order || 0), is_active !== false, req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ message: "Category not found." });
    res.json(result.rows[0]);
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ message: "Another category already uses this name or slug." });
    console.error(e);
    res.status(500).json({ message: "Could not update category." });
  }
});

app.delete("/api/admin/categories/:id", auth, requireAdmin, async (req, res) => {
  try {
    const countRes = await db.query("SELECT COUNT(*)::int AS count FROM products WHERE category_id = $1", [req.params.id]);
    if (countRes.rows[0].count > 0 && req.query.force !== "true") {
      return res.status(400).json({
        message: `This category has ${countRes.rows[0].count} item(s). Move or remove them first, or confirm unlinking.`
      });
    }
    await db.query("UPDATE products SET category_id = NULL WHERE category_id = $1", [req.params.id]);
    const deleted = await db.query("DELETE FROM categories WHERE id = $1 RETURNING name", [req.params.id]);
    if (!deleted.rows[0]) return res.status(404).json({ message: "Category not found." });
    res.json({ message: `Category "${deleted.rows[0].name}" deleted.` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not delete category." });
  }
});

// Admin: Orders & Out-for-Delivery Dispatch
app.get("/api/admin/orders", auth, requireAdmin, async (req, res) => {
  try {
    const values = [];
    let sql = `SELECT o.*, u.email AS account_email
               FROM orders o
               LEFT JOIN users u ON u.id = o.user_id
               WHERE 1=1`;
    if (req.query.status && req.query.status !== "All") {
      values.push(req.query.status);
      sql += ` AND o.status = $${values.length}`;
    }
    if (req.query.search) {
      values.push(`%${req.query.search.trim()}%`);
      sql += ` AND (
        CAST(o.id AS TEXT) ILIKE $${values.length}
        OR COALESCE(o.tracking_code, '') ILIKE $${values.length}
        OR o.customer_name ILIKE $${values.length}
        OR o.phone ILIKE $${values.length}
        OR o.city ILIKE $${values.length}
      )`;
    }
    sql += " ORDER BY o.created_at DESC";
    const result = await db.query(sql, values);
    res.json(await attachOrderDetails(result.rows));
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load orders." });
  }
});

app.patch("/api/admin/orders/:id/status", auth, requireAdmin, async (req, res) => {
  const { status, courier_name, courier_phone, estimated_delivery, delivery_notes, location, note } = req.body;
  if (!ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ message: `Invalid status. Allowed: ${ORDER_STATUSES.join(", ")}` });
  }

  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    const existingRes = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [req.params.id]);
    const existing = existingRes.rows[0];
    if (!existing) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Order not found." });
    }

    // Restore stock if cancelling a previously active order
    if (status === "Cancelled" && existing.status !== "Cancelled") {
      if (existing.status === "Delivered") {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Delivered orders cannot be cancelled." });
      }
      const items = await client.query("SELECT product_id, quantity FROM order_items WHERE order_id = $1", [existing.id]);
      for (const item of items.rows) {
        if (item.product_id) {
          await client.query("UPDATE products SET stock = stock + $1, updated_at = NOW() WHERE id = $2", [
            item.quantity,
            item.product_id
          ]);
        }
      }
    }

    const nextCourier = courier_name !== undefined ? String(courier_name).trim() : existing.courier_name;
    const nextCourierPhone = courier_phone !== undefined ? String(courier_phone).trim() : existing.courier_phone;
    const nextEta = estimated_delivery !== undefined ? String(estimated_delivery).trim() : existing.estimated_delivery;
    const nextNotes = delivery_notes !== undefined ? String(delivery_notes).trim() : existing.delivery_notes;
    const deliveredAt = status === "Delivered" ? new Date() : existing.delivered_at;

    const updatedRes = await client.query(
      `UPDATE orders
       SET status = $1,
           courier_name = $2,
           courier_phone = $3,
           estimated_delivery = $4,
           delivery_notes = $5,
           delivered_at = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [status, nextCourier, nextCourierPhone, nextEta, nextNotes, deliveredAt, existing.id]
    );

    const meta = STATUS_TRACKING_META[status];
    let description = (note || "").trim() || meta.description;
    if (status === "Out for Delivery" && nextCourier && !(note || "").trim()) {
      description = `Dispatched with ${nextCourier}${nextCourierPhone ? ` (${nextCourierPhone})` : ""}. ETA: ${nextEta || "Soon"}.`;
    }

    await client.query(
      `INSERT INTO order_tracking_events(order_id, status, title, description, location, updated_by)
       VALUES($1, $2, $3, $4, $5, $6)`,
      [existing.id, status, meta.title, description, (location || meta.location).trim(), req.user.name]
    );

    await client.query("COMMIT");
    const [detailed] = await attachOrderDetails(updatedRes.rows);
    res.json({ message: `Order #${existing.id} marked as ${status}.`, order: detailed });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error(e);
    res.status(500).json({ message: "Could not update order status." });
  } finally {
    client.release();
  }
});

// Admin: Users & Store Settings (Overall Control)
app.get("/api/admin/users", auth, requireAdmin, async (_req, res) => {
  try {
    const result = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.created_at,
              COUNT(o.id)::int AS order_count,
              COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'Cancelled'), 0)::numeric(10,2) AS total_spent
       FROM users u
       LEFT JOIN orders o ON o.user_id = u.id
       GROUP BY u.id
       ORDER BY u.created_at DESC`
    );
    res.json(result.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load users." });
  }
});

app.patch("/api/admin/users/:id/role", auth, requireAdmin, async (req, res) => {
  const { role } = req.body;
  if (!["user", "admin"].includes(role)) {
    return res.status(400).json({ message: "Role must be 'user' or 'admin'." });
  }
  if (String(req.params.id) === String(req.user.id) && role !== "admin") {
    return res.status(400).json({ message: "You cannot remove your own admin access." });
  }
  try {
    if (role !== "admin") {
      const admins = await db.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'");
      if (admins.rows[0].count <= 1) {
        return res.status(400).json({ message: "At least one admin account must remain." });
      }
    }
    const result = await db.query(
      "UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role, created_at",
      [role, req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ message: "User not found." });
    res.json(result.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not update user role." });
  }
});

app.get("/api/admin/settings", auth, requireAdmin, async (_req, res) => {
  try {
    res.json(await getStoreConfig());
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not load store settings." });
  }
});

app.put("/api/admin/settings", auth, requireAdmin, async (req, res) => {
  const { announcement_text, delivery_fee, free_delivery_threshold, store_open, default_eta } = req.body;
  const fee = Number(delivery_fee);
  const threshold = Number(free_delivery_threshold);
  if (!Number.isFinite(fee) || fee < 0 || !Number.isFinite(threshold) || threshold < 0) {
    return res.status(400).json({ message: "Delivery fee and threshold must be valid non-negative numbers." });
  }
  const updates = [
    ["announcement_text", String(announcement_text || "").trim() || "Free delivery on orders above ₹500"],
    ["delivery_fee", String(fee)],
    ["free_delivery_threshold", String(threshold)],
    ["store_open", store_open === false ? "false" : "true"],
    ["default_eta", String(default_eta || "30–45 mins").trim()]
  ];
  try {
    for (const [key, value] of updates) {
      await db.query(
        `INSERT INTO store_settings(key, value, updated_at) VALUES($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, value]
      );
    }
    res.json(await getStoreConfig());
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: "Could not update store settings." });
  }
});

// Serve frontend static assets cleanly alongside Live Server
const frontendDir = path.join(__dirname, "../frontend");
app.get("/login.html", (_req, res) => res.redirect("/"));
app.use(express.static(frontendDir));

app.use("/api", (_req, res) => {
  res.status(404).json({ message: "API endpoint not found." });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ message: "Something went wrong." });
});

const port = process.env.PORT || 5000;

initDb()
  .then(() => {
    app.listen(port, () => console.log(`Online Grocery Shop API running at http://localhost:${port}`));
  })
  .catch((err) => {
    console.error("Failed to initialize database:", err);
    process.exit(1);
  });
