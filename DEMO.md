# Local demo setup

This demo uses its own database at `data/demo/stockroom.db`. It does not change the normal app database. The demo database and login details are ignored by Git.

## Create the demo data

Use Node.js 22.11 or later. From the project folder:

```sh
npm ci
npm run build
npm run demo:seed
```

The command creates `data/demo/stockroom.db` and `data/demo/credentials.txt`. Open the credentials file to see the generated password and four email addresses. Northstar Distribution has an Admin, Manager, and Staff member. Harborline Retail has a separate Admin and warehouse so you can verify that one business cannot see the other's data. The script refuses to overwrite an existing demo database.

If you used an earlier one-business demo, its files can be kept in a separate backup folder before running the seed again. The current local workspace keeps that backup in `data/demo-backup-20261215`; new login details are in the new `data/demo/credentials.txt`.

## Run the demo alongside the normal app

On Windows PowerShell:

```powershell
$env:DATABASE_PATH = 'data/demo/stockroom.db'
$env:PORT = '3001'
$env:APP_ORIGIN = 'http://localhost:3001'
npm start
```

On macOS or Linux:

```sh
DATABASE_PATH=data/demo/stockroom.db PORT=3001 APP_ORIGIN=http://localhost:3001 npm start
```

Open [the local demo](http://localhost:3001). Sign in with any account listed in `data/demo/credentials.txt`. Keep the terminal open while using the demo. Port 3001 lets the normal app continue on port 3000.

## What to explore

| Area | Demo example |
| --- | --- |
| Team access | Admin sees all three warehouses. Manager sees Mumbai and Surat. Staff sees Surat only. |
| Business isolation | Sign in as Harborline Retail's Admin. Only Harborline Depot appears; Northstar products, orders, and warehouses remain inaccessible. |
| Warehouse Stock | Mumbai has available stock, low Packing Boxes, and out-of-stock Shipping Labels. Bengaluru has Shipping Labels assigned but opening stock is not set. |
| Purchase Orders | `PO-000001` is confirmed for five Packing Boxes in Mumbai. Use **Receive Order** to add them to stock. |
| Sales Orders | `SO-000001` is confirmed for three Water Bottles in Mumbai. Those three are reserved. Use **Mark as Shipped** to reduce physical stock and release the reservation. |
| Masters | Categories, suppliers, product units, and customers are ready for forms. |

These records are examples. Do not use the demo accounts or database for a real deployment. If you generated demo data before the second business was added, that existing database will not change. For a fresh demo, use a new checkout or move the existing `data/demo` folder aside before running the seed again.
