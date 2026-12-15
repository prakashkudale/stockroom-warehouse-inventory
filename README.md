# Stockroom

[GitHub repository](https://github.com/prakashkudale/stockroom-warehouse-inventory)

Stockroom is a warehouse inventory app for businesses with multiple locations and team roles. It runs locally as one Node.js server with a React interface and a SQLite database. The interface has light and dark themes and works on desktop and mobile screens.

## What is included

| Area | Current behavior |
| --- | --- |
| Accounts and access | Sign up, verify email, sign in, reset password, invite team members, and assign Admin, Manager, or Staff access to warehouses. |
| Warehouses and products | Manage warehouses and a shared product catalog. Admins maintain categories, suppliers, product units, and customers for form dropdowns. |
| Stock | Set an opening count; receive, issue, transfer, or correct stock; set minimum levels; view physical, reserved, and available quantities and movement history. |
| Bulk counts | Download a sample CSV, upload actual counts, review them, and run a persistent background job. View row results and download failures. |
| Orders | Create, confirm, and receive purchase orders. Create and confirm sales orders to reserve stock, then ship them. |
| API | The browser uses a session cookie. API clients can use a signed JWT bearer token. The server checks business and warehouse permissions. |

## Technology

| Part | Technology |
| --- | --- |
| Server | Node.js 22.11 or later, Express 5.1, TypeScript 5.9 |
| Interface | React 19.1, Vite 6.4, Plus Jakarta Sans 5.3, Lucide React 0.511 |
| Data | Node's built-in SQLite support; [SQL schema](src/server/schema.sql) |
| Validation and security | Zod 4.1, Helmet 8.1, password hashes, signed JWTs, server-side role checks |
| Email | Nodemailer 10.6 with SMTP, or a local outbox for development |

Node's SQLite support requires the `--experimental-sqlite` flag on Node 22. The project scripts include it.

## Project structure

Frontend features are grouped in `src/web/features`, with shared components, styles, and workspace navigation in their own folders. Backend feature modules are in `src/server/modules`; application setup, database access, security helpers, and the schema remain in `src/server`. Shared types and validation helpers live in `src/shared`, and automated checks are in `tests`.

## Run locally

Install Node.js 22.11 or later and npm. From the project folder:

```sh
npm ci
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000). The app creates its SQLite database and tables on first start; there is no separate migration command. The default database is `data/stockroom.db`. For live development, run `npm run dev`, set `APP_ORIGIN=http://localhost:5173` in `.env`, and open [http://localhost:5173](http://localhost:5173).

Create the first business account on the sign-up screen. Account setup, team invitations, and password resets send a branded HTML email with a plain-text fallback. Without SMTP settings, these messages are written to `data/outbox/` as JSON containing both versions and the action link; open the latest message there and follow its link. These files and the database are local and ignored by Git. For a ready-made example in an isolated database, follow the [demo setup](DEMO.md). The [sample-data seed script](scripts/seed-demo.ts), run with `npm run demo:seed`, creates two businesses, four users across three roles, four warehouses, sample products, stock states, and orders. Its random demo password is saved in `data/demo/credentials.txt`.

If you forget a password, choose **Forgot password?** on the sign-in screen. The reset link lasts 30 minutes. A new request invalidates the previous link. After saving a new password, all existing sessions and API tokens for that account end; sign in again.

## Configuration and deployment

Copy [`.env.example`](.env.example) to `.env` and change the values you need. Do not commit `.env` or generated credentials.

| Setting | Purpose |
| --- | --- |
| `APP_ORIGIN` | Public address for email links and origin checks. Default: `http://localhost:3000`. |
| `HOST`, `PORT` | Server address and port. Defaults: `127.0.0.1` and `3000`. |
| `DATABASE_PATH` | SQLite file path. Default: `data/stockroom.db`. |
| `OUTBOX_DIR` | Folder for local email messages when SMTP is absent. Default: `data/outbox`. |
| `JWT_SECRET` | Private 32-byte random key, encoded as 43 base64url characters. Required in production. Keep it stable across restarts. |
| `SMTP_URL`, `MAIL_FROM` | SMTP connection and sender address. Required for live email delivery in production. |

For a hosted deployment, install dependencies, build, and run `npm start` with `NODE_ENV=production`, a persistent writable database path, an HTTPS `APP_ORIGIN`, `JWT_SECRET`, `SMTP_URL`, and `MAIL_FROM`. Keep the secret and database private, back up the SQLite file, and send HTTPS traffic to the Node server through a reverse proxy. This project is not currently hosted; no live URL is supplied. Live SMTP delivery must be checked for the target host. Changing `JWT_SECRET` invalidates existing API tokens.

## Main flows and rules

Opening stock records the starting physical count once for a product at a warehouse. Zero is valid. Receiving and issuing stock are for arrivals and departures outside an app purchase order. To receive an app purchase order, use **Receive Order** so its status and stock change together; entering the same delivery manually would count it twice. Transfers move stock between warehouses together and can capture a destination's starting count in the transfer form. Confirmed sales orders reserve available stock. Shipping reduces physical stock and releases that reservation.

Physical stock is the amount at the location. Reserved stock is promised to confirmed sales orders. Available stock is physical minus reserved. Issuing or transferring stock cannot use reserved units. Stock changes, order changes, and history entries save together, with checks against stale forms and duplicate retries. Bulk Stock Count corrects measured physical counts; it is not an arrivals or departures import.

A bulk count job saves all its rows together. If any row becomes invalid after preview or a database update fails, the entire batch rolls back and the result explains why. A fresh file can be reviewed and submitted again.

Admin users manage the business. Managers act in assigned warehouses. Staff can view assigned warehouses and perform permitted routine stock movements. Archived and inactive records remain available for history but cannot be selected for new work. The server checks access on API requests even if a button is hidden in the interface.

## API access

The browser signs in with a protected session cookie. Another client can request a JWT by sending `POST /api/auth/login` with JSON like:

```json
{"email":"person@example.com","password":"your-password","client":"api"}
```

Send the returned token in `Authorization: Bearer <token>`. Tokens expire after 24 hours. `POST /api/auth/logout` revokes a bearer token. `GET /api/session` returns the signed-in user and business memberships. API routes check current membership and warehouse access; a valid token alone does not grant access to another business. A protected `JWT_SECRET` in `.env` signs the tokens in production.

All paths below start with `/api`. Use an organization ID from `GET /session`; use warehouse and product IDs returned by the list endpoints. List responses contain `items`, `total`, `page`, and `pageSize`. Valid page sizes are 25, 50, and 100. A `404` can mean that the record belongs to another business or is outside your warehouse access; `403` means your role cannot perform the action. Invalid input returns `400`, and a stale revision or conflicting stock action returns `409` with an `error` message.

| Task | Request | Main response |
| --- | --- | --- |
| Search products | `GET /organizations/{organizationId}/products?q=bottle&page=1&pageSize=25` | Product page with codes, prices, and master links. |
| View warehouse stock | `GET /organizations/{organizationId}/warehouses/{warehouseId}/stock?status=LOW&page=1&historyPage=1` | Stock page plus a separately paged movement history. `LOW` includes zero when the minimum is positive; `OUT` includes every zero count. |
| View purchase orders | `GET /organizations/{organizationId}/purchase-orders?status=CONFIRMED&page=1&pageSize=25` | Matching orders with lines and page total. |
| View sales orders | `GET /organizations/{organizationId}/sales-orders?status=DRAFT&page=1&pageSize=25` | Matching orders with lines and page total. |
| Track a bulk count | `GET /organizations/{organizationId}/warehouses/{warehouseId}/bulk-counts/{jobId}` | Job status and row results. |

To set an opening count, send `POST /organizations/{organizationId}/warehouses/{warehouseId}/opening-stock` with JSON:

```json
{"productId":"<product UUID>","productRevision":1,"quantityMilli":12500,"minimumMilli":5000,"requestId":"<new UUID>"}
```

`quantityMilli: 12500` means 12.5 stock units. Read the current product revision first; generate a new `requestId` for each intended save and reuse it only when retrying that same save. The server checks access, revisions, and stock rules again on every write.

## Checks

```sh
npm run build
npm test
node --experimental-sqlite --import tsx tests/browser-check.ts
```

The tests use isolated databases and captured email. They cover authentication, password recovery, tokens, roles and business isolation, masters and products, stock operations, orders, bulk jobs, conflicts, retries, search, and pagination. The browser check covers key screen flows and responsive behavior; it needs Chrome on Windows.

## Approach and challenges

I built the work in stages: accounts and roles, warehouses and product masters, stock movements, orders, then bulk jobs and the final interface. Each stage uses the same permission checks and stock history. Counts are stored as whole thousandths and prices as whole cents so ordinary decimal input does not introduce floating-point stock errors. Stock and order actions use database transactions so a failed action does not leave half of a change saved. A small business-scoped cache serves frequently used master lists; edits update a database version so other server instances refresh those lists. Stock and order values are read fresh.

I liked making the stock flow understandable across opening counts, transfers, reservations, and order receipt. I disliked the extra setup friction from Node's experimental SQLite flag. The hardest part was handling two people changing the same stock or form data while keeping counts and history consistent. A larger multi-server deployment would need a separate database and job infrastructure.

**Estimated time:** about 27 hours elapsed from starting around 11:30 on 14 December to this review around 14:15 on 15 December 2026. This includes breaks and is not a measured total of active coding hours.

## Known limits and submission items

- Purchase orders currently receive complete deliveries; partial receipts are not implemented.
- Prices and totals have no configured currency, tax, or delivery charges. Unit conversion is not implemented.
- Background bulk jobs persist in SQLite and resume after a server restart. An external queue and separate worker service are not included.
- A hosted deployment is not configured for a target environment. Local SMTP accepted test invitation and password-reset emails, and the recipient confirmed both arrived. Target-host delivery needs a separate check if deployed.

The original requirements and staged plan are in [PRD.md](PRD.md). The demo setup is in [DEMO.md](DEMO.md). The SQL schema is in [src/server/schema.sql](src/server/schema.sql).
