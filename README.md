# Aura Cafe

**Integrated e-commerce, point-of-sale and inventory management system**

Aura Cafe is a unified cafe commerce and operations platform that connects a customer-facing online storefront with staff order processing, ingredient-level inventory, recipe management, supplier replenishment and operational analytics.

Developed as a WS102 academic project, it demonstrates how retail transactions can drive inventory movements and supplier workflows in a connected information system rather than a collection of independent management screens.

> One storefront. One operational workflow. Connected commerce and inventory.

## Project overview

| Customer experience | Store operations | Management |
| --- | --- | --- |
| Browse the menu, customize products and add items to a cart. | Create counter orders and manage the POS queue. | Maintain products, recipes, ingredients and stock levels. |
| Choose pickup or delivery and record a payment method. | Review incoming orders, approve preparation and update fulfillment status. | Review supplier requests, stock adjustments, waste and analytics. |
| Track the order's progress. | Maintain order and receipt history. | Manage staff, shift sessions, payment reconciliation and refund audit records. |

The application includes cash and e-wallet payment-method selection. This describes the implemented order/payment-record workflow, not a verified live payment gateway or online funds transfer.

## System design

```mermaid
flowchart TD
    C["Customers"] --> F["Online storefront"]
    S["Store staff"] --> P["POS and operations dashboard"]
    A["Management"] --> P
    F --> R["React / TypeScript / Vite"]
    P --> R
    R <-->|UI state and persistence| Z["Zustand"]
    R <-->|REST / Auth / RPC / Realtime| D[("Supabase PostgreSQL")]
    D --- I["Products, recipes, inventory, orders and history"]
    D --- T["Database functions and stock adjustments"]
    R <-->|Administrative requests| B["Node.js / Express backend"]
    B <-->|Server-side database access| D
    E["Supplier mailbox"] -->|IMAP polling| B
    B -->|SMTP notifications| E
```

| Layer | Technology and responsibility |
| --- | --- |
| Presentation | React, TypeScript/TSX, Vite, React Router, Tailwind CSS, Radix UI and Material UI |
| Application state | Zustand; local application state, remote hydration and synchronization |
| Database and identity | Supabase PostgreSQL, Auth, REST endpoints, RPC functions, Storage and Realtime |
| Database logic | PL/pgSQL functions for order creation, recipe deduction, unit conversion and operational records |
| Backend | Node.js and Express; supplier request administration, shift sessions, reconciliation and refund audit operations |
| Email automation | ImapFlow for inbound supplier email; Nodemailer for outbound status notifications |
| Visualization | Recharts and dashboard analytics |

## How it works

1. **Order:** A customer selects menu products and customizations, chooses pickup or delivery, and submits an order. Staff can also create orders from the POS interface.
2. **Approve:** The order enters the staff queue. Cashier approval moves it from pending to preparing.
3. **Deduct ingredients:** The database order-status function calculates ingredient usage from product recipes, quantities, supported customization values and add-ons. Unit conversion aligns recipe measurements with inventory units, and inventory adjustments record consumption.
4. **Fulfill:** Staff advance order status and the customer can view tracking information. Receipts and operational history support review.
5. **Monitor stock:** Inventory thresholds, stock adjustments, waste logs and consumption analytics help management identify replenishment needs.
6. **Restock:** A separate backend listener reads eligible supplier emails, parses requests into Supabase and presents them for administrative review. Approval triggers the implemented stock adjustment workflow and supplier notifications.
7. **Review operations:** Shift sessions, payment reconciliation reports, refund audit logs and analytics provide management visibility.

### Recipe-driven inventory

A menu product and its inventory ingredients are separate entities. The `product_recipes` relationship associates each product with ingredient quantities; add-ons have their own inventory-usage mappings.

For example, approving a beverage order uses its recipe quantities multiplied by the number ordered, converts them to stock units and writes ingredient-deduction records.

The current `set_order_status` function locks the order row and performs deduction on the pending-to-preparing transition. The checked-in schema clamps stock at zero; strict insufficient-stock rejection, legal transition enforcement and repeated-transition protection should be hardened before production use.

## Data model

| Domain | Key database tables |
| --- | --- |
| Catalogue | `products`, `add_ons` |
| Recipes | `product_recipes`, `add_on_inventory_usage`, `unit_factors` |
| Orders | `orders`, `order_items` |
| Inventory | `inventory_items`, `inventory_adjustments`, `waste_logs`, `daily_inventory_snapshots` |
| Suppliers | `supplier_contacts`, `supplier_requests` |
| Store operations | `shift_sessions`, `payment_reconciliation_reports`, `refund_audit_logs` |
| Identity and history | `profiles`, `system_history_events` |

The [Supabase schema](supabase/schema.sql) defines relational tables, constraints, role policies, database functions, example data and analytics helpers such as inventory burn-rate and depletion estimates.

## Local setup

### Frontend

Install a compatible Node.js environment and npm, then run:

```bash
npm install
npm run dev
```

For a disposable Supabase development project, follow the [database setup guide](supabase/DEMO_SETUP.md) and review [schema.sql](supabase/schema.sql) before applying it. The setup guide is historical; the checked-in schema is the implementation reference for deduction timing and policies.

Create a local `.env.local` in the project root:

```dotenv
VITE_SUPABASE_URL=YOUR_SUPABASE_URL
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Use only the public anonymous/publishable client credential here. Never put the service-role key or mailbox credentials into Vite environment variables.

### Supplier and operations backend

Configure the server using [backend/.env.example](backend/.env.example). The separate Node process handles supplier inbox polling and privileged operations:

```bash
npm run backend:start
```

Server configuration includes Supabase URL and service-role credentials, IMAP mailbox settings, SMTP notification settings, an optional supplier-address fallback, and admin API configuration. Supplier contacts managed in the dashboard are stored in Supabase; the listener falls back to configured supplier addresses when that list is empty.

Keep the admin API private and use a strong server-side admin key. Do not expose the development authorization bypass or put privileged keys in a public browser bundle.

### Build

```bash
npm run build
```

See [password reset setup](PASSWORD_RESET_SETUP.md) for the Supabase recovery flow configuration.

## Repository structure

```text
src/app/pages/                 Storefront, tracking, authentication, dashboard
src/app/components/            Customer UI and shared components
src/app/components/dashboard/  POS, inventory, suppliers, products, analytics
src/app/lib/                   Supabase authentication, sync and realtime
src/app/store.ts               Application state and commerce workflows
src/app/routes.tsx             Application routes
backend/                       Express API, supplier email and operations services
supabase/                      PostgreSQL schema and demo setup
guidelines/                    UI implementation guidelines
```

## Scope and production readiness

Aura Cafe is an academic retail operations prototype. The README describes functionality present in the repository, not a fresh live deployment or end-to-end acceptance run.

The checked-in schema includes demo-oriented anonymous order and supplier policies, including broad write permissions. These are unsuitable for public production use without tighter ownership and role policies. The Express administrative endpoints use shared-key protection with an optional development bypass; production deployment requires stronger identity-based authorization and restricted network access. Inventory validation and lifecycle safeguards also require further testing and hardening.

The current repository exposes build and development commands but no dedicated automated test command in its root package scripts. A production release would need verified authorization, stock-concurrency and order lifecycle tests, supplier approval idempotency, real payment integration if required, and deployment/backup validation.

The product's focus is the connected retail workflow: **storefront → POS → recipe-based inventory → supplier replenishment → operational reporting**.
