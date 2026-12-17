# Online Grocery Shop

A full-stack grocery shopping application built with HTML, CSS, Vanilla JavaScript, Node.js, Express.js, and Neon PostgreSQL using JWT authentication and bcrypt password hashing.

## Application Flow
1. **Common Login Page (`frontend/index.html`)**
   - Entry page for both Admins and Users with a single common login form.
   - Includes Email, Password, Show/Hide Password toggle, Forgot Password reset flow, and Create Account registration.
   - Role-based redirection happens automatically after backend verification:
     - `admin` → `frontend/admin.html` (**Admin Dashboard**)
     - `user` → `frontend/user.html` (**User Dashboard**)

2. **User Dashboard (`frontend/user.html`)**
   - Navigation: Home, Shop, Categories, My Orders (with live delivery tracking), My Account, Cart, and Logout.
   - Browse products with images, prices, descriptions, search, category filters, sorting, and inline cart controls.

3. **Admin Dashboard (`frontend/admin.html`)**
   - Protected by backend `requireAdmin` authorization and frontend session guard.
   - Navigation: Dashboard Overview, Manage Products, Manage Categories, Manage Orders, Manage Users, Stock Management, and Logout.

## Setup
1. Create a Neon PostgreSQL database and run `backend/schema.sql` and `backend/seed.sql` (the backend also applies idempotent schema setup automatically on startup).
2. Configure `backend/.env` from `backend/.env.example`:
   - `DATABASE_URL`
   - `JWT_SECRET`
   - `CLIENT_ORIGIN`
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` (default seeded admin: `admin@onlinegrocery.com` / `Admin@1234`)
3. Install dependencies and start the server:
```bash
cd backend
npm install
npm run dev
```
4. Open `http://localhost:5000` (or Live Server at `http://127.0.0.1:5500`) to land on the common Login Page.

## API Endpoints
- `GET /api/health`
- `GET /api/store-config`
- `GET /api/categories`
- `GET /api/products`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `GET /api/auth/me` & `PUT /api/auth/me` & `PUT /api/auth/password`
- `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id/tracking`, `GET /api/track/:code`, `POST /api/orders/:id/cancel`
- `GET /api/admin/overview` (Admin)
- `GET/POST/PUT/DELETE /api/admin/products` & `PATCH /api/admin/products/:id/stock` (Admin)
- `GET/POST/PUT/DELETE /api/admin/categories` (Admin)
- `GET /api/admin/orders` & `PATCH /api/admin/orders/:id/status` (Admin)
- `GET /api/admin/users` & `PATCH /api/admin/users/:id/role` (Admin)
- `GET/PUT /api/admin/settings` (Admin)
