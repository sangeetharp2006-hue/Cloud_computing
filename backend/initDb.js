const bcrypt = require("bcryptjs");
const db = require("./db");

async function initDb() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(160) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'user',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'user';

    CREATE TABLE IF NOT EXISTS password_resets (
      id BIGSERIAL PRIMARY KEY,
      email VARCHAR(160) NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS categories (
      id BIGSERIAL PRIMARY KEY,
      name VARCHAR(80) UNIQUE NOT NULL,
      slug VARCHAR(90) UNIQUE NOT NULL,
      icon VARCHAR(20) DEFAULT '🛒',
      description TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    ALTER TABLE categories ADD COLUMN IF NOT EXISTS icon VARCHAR(20) DEFAULT '🛒';
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE categories ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

    CREATE TABLE IF NOT EXISTS products (
      id BIGSERIAL PRIMARY KEY,
      category_id BIGINT REFERENCES categories(id) ON DELETE SET NULL,
      name VARCHAR(140) NOT NULL,
      description TEXT DEFAULT '',
      price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
      unit VARCHAR(30) DEFAULT '1 item',
      image_url TEXT DEFAULT '',
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    ALTER TABLE products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

    CREATE TABLE IF NOT EXISTS orders (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id),
      customer_name VARCHAR(100) NOT NULL,
      phone VARCHAR(25) NOT NULL,
      address TEXT NOT NULL,
      city VARCHAR(100) NOT NULL,
      postal_code VARCHAR(15) NOT NULL,
      subtotal NUMERIC(10,2) NOT NULL,
      delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
      total NUMERIC(10,2) NOT NULL,
      payment_method VARCHAR(30) NOT NULL DEFAULT 'COD',
      status VARCHAR(30) NOT NULL DEFAULT 'Placed',
      tracking_code VARCHAR(32) UNIQUE,
      courier_name VARCHAR(100) DEFAULT '',
      courier_phone VARCHAR(25) DEFAULT '',
      estimated_delivery VARCHAR(80) DEFAULT '30–45 mins',
      delivery_notes TEXT DEFAULT '',
      delivered_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_code VARCHAR(32);
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_name VARCHAR(100) DEFAULT '';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_phone VARCHAR(25) DEFAULT '';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS estimated_delivery VARCHAR(80) DEFAULT '30–45 mins';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_notes TEXT DEFAULT '';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_tracking_code ON orders(tracking_code) WHERE tracking_code IS NOT NULL;

    CREATE TABLE IF NOT EXISTS order_items (
      id BIGSERIAL PRIMARY KEY,
      order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id BIGINT REFERENCES products(id) ON DELETE SET NULL,
      product_name VARCHAR(140) NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price NUMERIC(10,2) NOT NULL,
      line_total NUMERIC(10,2) NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_tracking_events (
      id BIGSERIAL PRIMARY KEY,
      order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status VARCHAR(30) NOT NULL,
      title VARCHAR(120) NOT NULL,
      description TEXT DEFAULT '',
      location VARCHAR(120) DEFAULT '',
      updated_by VARCHAR(100) DEFAULT 'System',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      key VARCHAR(60) PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_tracking_order ON order_tracking_events(order_id);
    CREATE INDEX IF NOT EXISTS idx_resets_email ON password_resets(email);
  `);

  const categoryDefaults = [
    ["fruits", "🍎", "Fresh seasonal fruits", 1],
    ["vegetables", "🥦", "Farm green produce", 2],
    ["dairy", "🥛", "Daily dairy essentials", 3],
    ["bakery", "🥖", "Freshly baked items", 4],
    ["snacks", "🥜", "Roasted & healthy snacks", 5],
    ["beverages", "🧃", "Juices & drinks", 6]
  ];
  for (const [slug, icon, description, sortOrder] of categoryDefaults) {
    await db.query(
      `UPDATE categories
       SET icon = CASE WHEN icon IS NULL OR icon = '🛒' OR icon = '' THEN $2 ELSE icon END,
           description = CASE WHEN description IS NULL OR description = '' THEN $3 ELSE description END,
           sort_order = CASE WHEN sort_order = 0 THEN $4 ELSE sort_order END
       WHERE slug = $1`,
      [slug, icon, description, sortOrder]
    );
  }

  const defaultSettings = [
    ["announcement_text", "Free delivery on orders above ₹500"],
    ["delivery_fee", "40"],
    ["free_delivery_threshold", "500"],
    ["store_open", "true"],
    ["default_eta", "30–45 mins"]
  ];
  for (const [key, value] of defaultSettings) {
    await db.query(
      "INSERT INTO store_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING",
      [key, value]
    );
  }

  const legacyOrders = await db.query("SELECT id, status, created_at FROM orders WHERE tracking_code IS NULL");
  for (const ord of legacyOrders.rows) {
    const code = `OGS-${new Date(ord.created_at || Date.now()).getFullYear()}-${String(ord.id).padStart(5, "0")}`;
    await db.query("UPDATE orders SET tracking_code=$1 WHERE id=$2", [code, ord.id]);
    const evtCheck = await db.query("SELECT 1 FROM order_tracking_events WHERE order_id=$1 LIMIT 1", [ord.id]);
    if (!evtCheck.rows.length) {
      await db.query(
        `INSERT INTO order_tracking_events (order_id, status, title, description, location, updated_by, created_at)
         VALUES ($1, $2, $3, $4, $5, 'System', $6)`,
        [ord.id, ord.status || "Placed", `Order ${ord.status || "Placed"}`, "Order recorded in Online Grocery Shop.", "Central Store Hub", ord.created_at || new Date()]
      );
    }
  }

  const adminCheck = await db.query("SELECT id FROM users WHERE role='admin' LIMIT 1");
  if (!adminCheck.rows.length) {
    const adminEmail = (process.env.ADMIN_EMAIL || "admin@onlinegrocery.com").trim().toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD || "Admin@1234";
    const adminName = process.env.ADMIN_NAME || "Store Admin";
    const existingUser = await db.query("SELECT id FROM users WHERE email=$1", [adminEmail]);
    if (existingUser.rows.length) {
      await db.query("UPDATE users SET role='admin' WHERE id=$1", [existingUser.rows[0].id]);
    } else {
      const hash = await bcrypt.hash(adminPassword, 12);
      await db.query(
        "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')",
        [adminName, adminEmail, hash]
      );
    }
    console.log(`Admin account ready: ${adminEmail}`);
  }
}

module.exports = initDb;
